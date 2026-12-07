
const axios = require("axios");

const verifyPremiumUser = async (req, res, next) => {
  try {
    const uid = req.user?.uid;

    if (!uid) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized request",
      });
    }

    const apiKey = process.env.REVENUECAT_SECRET_API_KEY;
    const projectId = process.env.REVENUECAT_PROJECT_ID;
    const entitlementId = process.env.REVENUECAT_ENTITLEMENT_ID;

    const allowSandbox =
      process.env.REVENUECAT_ALLOW_SANDBOX === "true";

      const sandboxTestUids = (
  process.env.REVENUECAT_SANDBOX_TEST_UIDS || ""
)
  .split(",")
  .map((uid) => uid.trim())
  .filter(Boolean);

    if (!apiKey || !projectId || !entitlementId) {
      console.error("RevenueCat configuration missing");

      return res.status(503).json({
        success: false,
        message: "Subscription verification unavailable.",
      });
    }

    const baseUrl = "https://api.revenuecat.com";

    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    };

    const endpoint =
      `/v2/projects/${encodeURIComponent(projectId)}` +
      `/customers/${encodeURIComponent(uid)}/subscriptions`;

    const readList = async (path) => {
      const items = [];
      const visited = new Set();

      while (path) {
        const url = new URL(path, baseUrl);

        if (
          url.origin !== baseUrl ||
          !url.pathname.startsWith(
            `/v2/projects/${encodeURIComponent(projectId)}/`
          ) ||
          visited.has(url.href) ||
          visited.size >= 20
        ) {
          throw new Error("Invalid RevenueCat pagination");
        }

        visited.add(url.href);

        const response = await axios.get(url.href, {
          headers,
          timeout: 10000,
          maxRedirects: 0,
        });

        if (!Array.isArray(response.data?.items)) {
          throw new Error("Invalid RevenueCat response");
        }

        items.push(...response.data.items);
        path = response.data.next_page || null;
      }

      return items;
    };

    const subscriptions = await readList(endpoint);

    let hasPremium = false;

    for (const subscription of subscriptions) {
      const validEnvironment =
  subscription.environment === "production" ||
  (
    allowSandbox &&
    subscription.environment === "sandbox" &&
    sandboxTestUids.includes(uid)
  );

      if (
        subscription.gives_access !== true ||
        !validEnvironment ||
        subscription.store !== "app_store"
      ) {
        continue;
      }

      let entitlements = subscription.entitlements?.items;

      if (!Array.isArray(entitlements)) {
        throw new Error("Invalid entitlement response");
      }

      if (subscription.entitlements?.next_page) {
        const remaining = await readList(
          subscription.entitlements.next_page
        );

        entitlements = [...entitlements, ...remaining];
      }

      const validEntitlement = entitlements.some(
        (item) =>
          item.id === entitlementId &&
          item.state === "active"
      );

      if (validEntitlement) {
        hasPremium = true;
        break;
      }
    }

    if (!hasPremium) {
      return res.status(403).json({
        success: false,
        message: "Premium subscription required.",
      });
    }

    return next();

  } catch (error) {
    const status = error.response?.status;

    if (status === 404) {
      return res.status(403).json({
        success: false,
        message: "Premium subscription required.",
      });
    }

    console.error(
      "RevenueCat verification error:",
      status || error.code || "UNKNOWN"
    );

    return res.status(503).json({
      success: false,
      message: "Unable to verify premium access.",
    });
  }
};

module.exports = verifyPremiumUser;
