const fs = require('fs');

function createSettingsStore(filePath, normalize, defaults) {
    function load() {
        try {
            if (fs.existsSync(filePath)) {
                return normalize({ ...defaults, ...JSON.parse(fs.readFileSync(filePath, 'utf8')) });
            }
        } catch (error) {
            console.error(`Error loading ${filePath}:`, error);
        }
        return normalize(defaults);
    }

    function save(settings) {
        const temporaryPath = `${filePath}.tmp`;
        try {
            fs.writeFileSync(temporaryPath, JSON.stringify(normalize(settings), null, 2), 'utf8');
            fs.renameSync(temporaryPath, filePath);
            return true;
        } catch (error) {
            console.error(`Error saving ${filePath}:`, error);
            try {
                if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
            } catch {
                // Best-effort cleanup only.
            }
            return false;
        }
    }

    return { load, save };
}

module.exports = { createSettingsStore };
