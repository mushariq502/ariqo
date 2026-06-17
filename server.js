const rateLimit = require("express-rate-limit");
const express = require("express");
const cors = require("cors");
require("dotenv").config();
const verifyFirebaseToken = require("./middleware/auth");
const verifyPremiumUser = require("./middleware/premium");

const app = express();

const globalLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 1 minute me max 100 requests per IP
  message: {
    success: false,
    message: "Too many requests. Please try again later.",
  },
});

app.use(globalLimiter);

const downloadLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20, // 1 minute me max 20 requests
  message: {
    success: false,
    message: "Too many requests. Please try again later.",
  },
});

const downloadRoutes = require("./routes/download");

app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "20kb" }));
app.use("/public", express.static("public"));

app.use(
  "/api/download",
  downloadLimiter,
  verifyFirebaseToken,
  verifyPremiumUser,
  downloadRoutes
);

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Ariqo - Video & Reel Saver Backend Running 🚀",
  });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});