const { dbAdmin } = require("../utils/firebaseAdmin");

const verifyPremiumUser = async (req, res, next) => {
  try {
    const uid = req.user?.uid;

    if (!uid) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized request",
      });
    }

    const userDoc = await dbAdmin
  .collection("users")
  .doc(uid)
  .get();

    if (!userDoc.exists) {
      return res.status(403).json({
        success: false,
        message: "Premium subscription required.",
      });
    }

    const userData = userDoc.data();

    if (userData.premium !== true) {
      return res.status(403).json({
        success: false,
        message: "Premium subscription required.",
      });
    }

    next();
  } catch (error) {
    console.log("Premium Check Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to verify premium access.",
    });
  }
};

module.exports = verifyPremiumUser;