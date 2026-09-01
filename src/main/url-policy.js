const ALLOWED_EXTERNAL_PROTOCOLS = ['http:', 'https:'];

function isAllowedExternalUrl(url) {
    if (!url || typeof url !== 'string') {
        return false;
    }

    try {
        const urlObj = new URL(url);
        return ALLOWED_EXTERNAL_PROTOCOLS.includes(urlObj.protocol);
    } catch {
        return false;
    }
}

module.exports = {
    ALLOWED_EXTERNAL_PROTOCOLS,
    isAllowedExternalUrl,
};