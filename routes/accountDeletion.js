const axios = require("axios");
const { randomUUID, createHmac } = require("node:crypto");

// Never derive a deletion target from a URL parameter, email, or request body.
function deletionService({ auth, db, eraseCustomer, signingKey, verifiedFrom, now = Date.now }) {
  if (typeof signingKey !== "string" || signingKey.length < 32) throw new Error("Missing deletion signing key");
  if (!Number.isSafeInteger(verifiedFrom) || verifiedFrom <= 0 || verifiedFrom > now()) throw new Error("Missing verified rules cutoff");
  const proof = (uid, created, requested, cutoff) => createHmac("sha256", signingKey)
    .update(JSON.stringify([uid, created, requested, cutoff])).digest("hex");
  const jobs = db.collection("accountDeletions");
  async function request(req, res) {
    res.set("Cache-Control", "no-store");
    const { uid, auth_time: signedIn, email_verified: verified } = req.user || {};
    if (!verified || typeof uid !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
      return res.sendStatus(403);
    }
    const age = now() - signedIn * 1000;
    if (!Number.isSafeInteger(signedIn) || age < 0 || age > 120000) {
      return res.status(401).json({ code: "REAUTH" });
    }
    if (Object.keys(req.query || {}).length || req.body?.confirm !== "delete-my-account" ||
        Object.keys(req.body).length !== 1) return res.sendStatus(400);

    try {
      const user = await auth.getUser(uid);
      const created = Date.parse(user.metadata.creationTime);
      if (user.disabled || !user.emailVerified || !user.email || !Number.isFinite(created) ||
          created > signedIn * 1000 + 999) return res.sendStatus(403);
      const ref = jobs.doc(uid);
      await db.runTransaction(async tx => {
        const existing = await tx.get(ref);
        if (existing.exists) {
          const prior = existing.data();
          if (prior.created !== created || prior.proof !== proof(uid, created, prior.requested, prior.cutoff)) throw new Error("Account changed");
          return;
        }
        const requested = now();
        tx.create(ref, { created, requested, cutoff: verifiedFrom, proof: proof(uid, created, requested, verifiedFrom),
          // Restricted to operators until they send a completion notice.
          notifyEmail: user.email,
          phase: "firebase", due: requested, attempts: 0 });
      });
      return res.status(202).json({ status: "accepted" });
    } catch {
      return res.sendStatus(503);
    }
  }

  async function current(uid, created) {
    try {
      const user = await auth.getUser(uid);
      if (user.uid !== uid || Date.parse(user.metadata.creationTime) !== created) throw new Error("UID reused");
      return user;
    } catch (error) {
      if (error.code === "auth/user-not-found") return null;
      throw error;
    }
  }

  function matchesOwner(owner, job) {
    return owner && owner.emailVerified && owner.email && owner.email === job.notifyEmail;
  }

  async function requireDisabledOwner(uid, job) {
    const owner = await current(uid, job.created);
    if (!matchesOwner(owner, job) || !owner.disabled) throw new Error("Account changed");
    return owner;
  }

  async function step(uid, job) {
    const user = await current(uid, job.created);
    if (job.phase === "firebase") {
      if (user && !matchesOwner(user, job)) throw new Error("Account changed");
      if (user && !user.disabled) await auth.updateUser(uid, { disabled: true });
      // The job marker blocks client writes in the companion Firestore rules.
      // Old rules did not bind the submitted UID to the writer. Use server
      // creation metadata, never a client timestamp. Preserve uncertain records.
      const { FieldPath } = require("firebase-admin/firestore");
      let legacy = Boolean(job.legacy);
      let cursor = job.cursor;
      for (let page = 0; page < 5; page++) {
        let query = db.collection("feedback").where("uid", "==", uid).orderBy(FieldPath.documentId());
        if (cursor) query = query.startAfter(cursor);
        const entries = await query.limit(200).get();
        if (entries.empty) {
          const profile = db.collection("users").doc(uid);
          const snapshot = await profile.get();
          if (snapshot.exists) {
            const data = snapshot.data();
            const createdAt = snapshot.createTime?.toMillis();
            if (!user || data.uid !== uid || !snapshot.updateTime ||
                !Number.isFinite(createdAt) || createdAt < job.created) {
              throw new Error("Profile ownership uncertain");
            }
            // Auth and Firestore cannot commit atomically. Never reassign UIDs.
            const owner = await requireDisabledOwner(uid, job);
            if (data.email !== owner.email) throw new Error("Profile owner changed");
            await profile.delete({ lastUpdateTime: snapshot.updateTime });
          }
          if (user) {
            await requireDisabledOwner(uid, job);
            try { await auth.deleteUser(uid); }
            catch (error) { if (error.code !== "auth/user-not-found") throw error; }
          } else if (await current(uid, job.created)) {
            throw new Error("Unexpected account");
          }
          return { phase: "provider", legacy, cursor: null, due: now() + 60000, removed: now() };
        }
        const batch = db.batch();
        let count = 0;
        for (const entry of entries.docs) {
          if (entry.data().uid !== uid) throw new Error("Ownership mismatch");
          cursor = entry.id;
          const createdAt = entry.createTime?.toMillis();
          // A matching UID alone cannot attribute feedback from an earlier account.
          if (!Number.isFinite(createdAt) || createdAt < job.cutoff || createdAt < job.created) {
            legacy = true;
            continue;
          }
          count++;
          batch.delete(entry.ref, { lastUpdateTime: entry.updateTime });
        }
        if (count) {
          await requireDisabledOwner(uid, job);
          await batch.commit();
        }
      }
      return { due: now(), legacy, cursor };
    }
    if (user) throw new Error("Unexpected account");
    if (job.phase === "provider") {
      const result = await eraseCustomer(uid, job.sent === true);
      if (result === "review") return { phase: "review", providerReview: true, due: null };
      if (result === "pending") return { sent: true, due: now() + 60000 };
      if (result !== "absent") throw new Error("Unconfirmed erasure");
      // The operator must resolve legacy matches and confirm delivery separately.
      return { phase: job.legacy ? "review" : "notify", providerReview: false, due: null };
    }
    if (job.phase === "purge" && !job.notifyEmail && !job.legacy && !job.providerReview &&
        Number.isFinite(job.notifiedAt) && job.notifiedAt >= job.removed && job.notifiedAt <= now()) {
      // Keep the write barrier beyond the lifetime of previously issued ID tokens.
      if (now() >= job.removed + 7200000) return null;
      return { due: job.removed + 7200000 };
    }
    throw new Error("Unexpected phase");
  }

  async function run(ref) {
    const lease = randomUUID();
    const job = await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const data = snap.data();
      if (!Number.isFinite(data?.due) || data.due > now()) return null;
      if (data.proof !== proof(ref.id, data.created, data.requested, data.cutoff)) {
        tx.update(ref, { phase: "invalid", due: null });
        console.warn("Rejected unsigned deletion job");
        return null;
      }
      tx.update(ref, { lease, due: now() + 300000 });
      return data;
    });
    if (!job) return;
    let change;
    try {
      change = await step(ref.id, job);
      if (change) change.attempts = 0;
    } catch {
      const attempts = job.attempts + 1;
      change = { attempts, due: now() + Math.min(3600000, 15000 * 2 ** Math.min(attempts, 8)) };
      console.warn("Account deletion pending retry");
    }
    await db.runTransaction(async tx => {
      if ((await tx.get(ref)).data()?.lease !== lease) return;
      if (change) tx.update(ref, { ...change, lease: null });
      else tx.delete(ref);
    });
  }

  async function drain() {
    const due = await jobs.where("due", "<=", now()).orderBy("due").limit(10).get();
    for (const snap of due.docs) await run(snap.ref);
  }
  return { request, drain };
}

async function eraseRevenueCat(uid, sent, http = axios, env = process.env) {
  const key = env.REVENUECAT_DELETION_API_KEY;
  const project = env.REVENUECAT_PROJECT_ID;
  if (!key || !project || !/^proj[a-zA-Z0-9_-]+$/.test(project)) return "review";
  const url = "https://api.revenuecat.com/v2/projects/" + encodeURIComponent(project) +
    "/customers/" + encodeURIComponent(uid);
  const options = {
    headers: { Authorization: "Bearer " + key },
    timeout: 10000, maxRedirects: 0,
    validateStatus: status => status === 200 || status === 404,
  };
  const customer = await http.get(url, options);
  // A first-read 404 can also indicate a configuration problem.
  if (customer.status === 404) return sent ? "absent" : "review";
  if (customer.data?.id !== uid) return "review";
  if (sent) throw new Error("Awaiting provider confirmation");
  const aliases = await http.get(url + "/aliases", options);
  const list = aliases.data;
  if (aliases.status !== 200 || list?.object !== "list" || !Array.isArray(list.items) ||
      list.next_page || list.items.some(item => item.id !== uid)) return "review";
  const result = await http.delete(url, options);
  return result.status === 200 ? "pending" : "review";
}

function configuredService() {
  // Opt in only after protecting the queue and all affected writes with rules.
  if (process.env.ACCOUNT_DELETION_ENABLED !== "true") return;
  const { authAdmin, dbAdmin } = require("../utils/firebaseAdmin");
  const signingKey = process.env.ACCOUNT_DELETION_SIGNING_KEY;
  if (!signingKey || signingKey.length < 32) {
    console.warn("Deletion disabled: signing key unavailable");
    return;
  }
  const cutoff = process.env.FEEDBACK_OWNERSHIP_VERIFIED_FROM;
  const verifiedFrom = Date.parse(cutoff);
  if (!cutoff?.endsWith("Z") || !Number.isFinite(verifiedFrom) || verifiedFrom > Date.now() ||
      !process.env.REVENUECAT_DELETION_API_KEY || !/^proj[a-zA-Z0-9_-]+$/.test(process.env.REVENUECAT_PROJECT_ID || "")) {
    console.warn("Deletion disabled: missing ownership cutoff or provider settings");
    return;
  }
  return deletionService({ auth: authAdmin, db: dbAdmin, eraseCustomer: eraseRevenueCat, signingKey, verifiedFrom });
}

function install(app, verifyFirebaseToken) {
  const service = configuredService();
  if (!service) return;
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try { await service.drain(); }
    catch { console.warn("Account deletion queue unavailable"); }
    finally { busy = false; }
  }
  app.post("/api/account/delete", verifyFirebaseToken, async (req, res) => {
    await service.request(req, res);
    if (res.statusCode === 202) void tick();
  });
  setInterval(tick, 60000).unref();
  void tick();
}

// Optional scheduled single pass. No public worker endpoint or keep-alive route.
if (require.main === module && process.argv[2] === "--drain") {
  (async () => {
    const service = configuredService();
    if (!service) throw new Error("Worker disabled");
    await service.drain();
  })().catch(() => {
    console.error("Deletion worker configuration or queue unavailable");
    process.exitCode = 1;
  });
}

module.exports = { install, deletionService, eraseRevenueCat };
