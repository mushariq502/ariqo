const axios = require("axios");
const { getProvider } = require("./provider");

const RAPIDAPI_URL =
  "https://instagram-downloader-download-instagram-stories-videos4.p.rapidapi.com/convert";

const INSTAGRAM_HOSTS = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
  "instagr.am",
  "www.instagr.am",
]);

const detectInstagram = (url) => {
  if (typeof url !== "string") {
    return false;
  }

  try {
    const parsed = new URL(url);
    const pathSegments = parsed.pathname.split("/").filter(Boolean);
    const mediaType = pathSegments[0]?.toLowerCase();

    return (
      parsed.protocol === "https:" &&
      (!parsed.port || parsed.port === "443") &&
      !parsed.username &&
      !parsed.password &&
      INSTAGRAM_HOSTS.has(parsed.hostname.toLowerCase()) &&
      ["reel", "p", "tv"].includes(mediaType) &&
      pathSegments.length === 2 &&
      Boolean(pathSegments[1])
    );
  } catch {
    return false;
  }
};

const cleanInstagramUrl = (url) => {
  return url.split("?")[0];
};

const getDummyInstagramMedia = async (url) => {
  return {
    mediaType: "video",
    thumbnail:
      "https://dummyimage.com/600x400/173354/ffffff&text=Instagram+Preview",
    downloadUrl:
  `${process.env.BASE_URL || "https://ariqo.onrender.com"}/public/test-video.mp4`,
    originalUrl: url,
  };
};

const getRealInstagramMedia = async (url) => {
  const cleanUrl = cleanInstagramUrl(url);

  if (!process.env.RAPIDAPI_KEY) {
    throw new Error("RapidAPI key missing in .env file.");
  }

  if (!process.env.RAPIDAPI_HOST) {
    throw new Error("RapidAPI host missing in .env file.");
  }

  const response = await axios.get(RAPIDAPI_URL, {
    params: {
      url: cleanUrl,
    },
    headers: {
      "Content-Type": "application/json",
      "x-rapidapi-key": process.env.RAPIDAPI_KEY,
      "x-rapidapi-host": process.env.RAPIDAPI_HOST,
    },
    timeout: 20000,
  });

  const data = response.data;

  if (
    !data ||
    !data.media ||
    !Array.isArray(data.media) ||
    data.media.length === 0
  ) {
    throw new Error("Instagram media not found.");
  }

  const media =
    data.media.find((item) => item.type === "video") ||
    data.media[0];

  if (!media.url) {
    throw new Error("Instagram download URL not found.");
  }

  return {
    mediaType: media.type || "video",
    quality: media.quality || "HD",
    thumbnail:
      media.thumbnail ||
      "https://dummyimage.com/600x400/173354/ffffff&text=Instagram+Preview",
    downloadUrl: media.url,
    originalUrl: cleanUrl,
  };
};

const getInstagramMedia = async (url) => {
  const provider = getProvider();

  if (provider === "dummy") {
    return await getDummyInstagramMedia(url);
  }

  if (provider === "real" || provider === "rapidapi") {
    return await getRealInstagramMedia(url);
  }

  throw new Error("Invalid download provider.");
};

module.exports = {
  detectInstagram,
  getInstagramMedia,
};