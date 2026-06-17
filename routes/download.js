const express = require("express");
const { detectInstagram, getInstagramMedia } = require("../services/instagram");
const { detectFacebook, getFacebookMedia } = require("../services/facebook");
const { getProvider } = require("../services/provider");

const router = express.Router();

router.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Download route working 🚀",
  });
});

router.post("/", async (req, res) => {
  try {
    const { url } = req.body;


    if (!url) {
      
      return res.status(400).json({
        success: false,
        message: "URL is required",
      });
    }

    let platform = "unknown";

    if (detectInstagram(url)) {
  platform = "instagram";
}

    if (platform === "unknown") {
      return res.status(400).json({
        success: false,
        message: "Only Instagram public links are supported in this version.",
      });
    }

   let mediaData = null;

   const provider = getProvider();

if (platform === "instagram") {
  mediaData = await getInstagramMedia(url);
}

if (platform === "facebook") {
  mediaData = await getFacebookMedia(url);
}

return res.json({
  success: true,
  platform,
  provider,
  ...mediaData,
  message: `${platform} media fetched successfully 🚀`,
});

  } catch (error) {
  console.log("Download Route Error:", error.message);

  return res.status(500).json({
    success: false,
    message: "Unable to process this request right now."
  });
}
});

module.exports = router;