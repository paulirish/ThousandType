importScripts(
    'node_modules/opentype.js/dist/opentype.js',
    'writer-utils.js',
    'monospace.js',
    'digitgrouper.js'
);

self.onmessage = function(e) {
    const { fontBuffer, options, index } = e.data;
    try {
        const patchedBuffer = self.DigitGrouper.patchFont(fontBuffer, options);
        self.postMessage({ patchedBuffer, index }, [patchedBuffer]);
    } catch (err) {
        self.postMessage({ error: err.message, index });
    }
};
