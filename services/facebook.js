const detectFacebook = (url) => {
  return (
    url.includes("facebook.com") ||
    url.includes("fb.watch")
  );
};

const getFacebookMedia = async (url) => {
  return {
    mediaType: "video",
    thumbnail:
      "https://dummyimage.com/600x400/173354/ffffff&text=Facebook+Preview",
    downloadUrl:
      "http://10.10.5.163:5000/public/test-video.mp4",
    originalUrl: url,
  };
};

module.exports = {
  detectFacebook,
  getFacebookMedia,
};