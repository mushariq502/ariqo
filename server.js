const rateLimit = require("express-rate-limit");
const express = require("express");
const cors = require("cors");
require("dotenv").config();
const verifyFirebaseToken = require("./middleware/auth");
const verifyPremiumUser = require("./middleware/premium");

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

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
require("./routes/accountDeletion").install(app, verifyFirebaseToken);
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

// Handle unknown routes
app.use((req, res) => {
  return res.status(404).json({
    success: false,
    message: "Route not found.",
  });
});

// Global error handler
app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      message: "Request payload is too large.",
    });
  }

  if (error.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      message: "Invalid request format.",
    });
  }

  console.error("Internal server error.");

  return res.status(500).json({
    success: false,
    message: "Something went wrong. Please try again.",
  });
});


const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});