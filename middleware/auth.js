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

    const idToken = authHeader.split("Bearer ")[1];

    const decodedToken = await authAdmin.verifyIdToken(idToken);

    req.user = decodedToken;

    next();
  } catch (error) {
    console.log("Firebase Token Error:", error.message);

    return res.status(401).json({
      success: false,
      message: "Unauthorized request",
    });
  }
};

module.exports = verifyFirebaseToken;