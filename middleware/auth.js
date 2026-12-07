
const { authAdmin } = require("../utils/firebaseAdmin");

const verifyFirebaseToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized request",
      });
    }

    const idToken = authHeader.slice(7).trim();

    if (!idToken) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized request",
      });
    }

    const decodedToken = await authAdmin.verifyIdToken(
      idToken,
      true
    );

    if (decodedToken.email_verified !== true) {
      return res.status(403).json({
        success: false,
        message: "Please verify your email address.",
      });
    }

    req.user = decodedToken;

    return next();

  } catch (error) {
    console.error(
      "Firebase Token Error:",
      error.code || "UNKNOWN"
    );

    return res.status(401).json({
      success: false,
      message: "Unauthorized request",
    });
  }
};

module.exports = verifyFirebaseToken;
