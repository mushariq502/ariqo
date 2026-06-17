const getProvider = () => {
  return process.env.DOWNLOAD_PROVIDER || "dummy";
};

module.exports = {
  getProvider,
};