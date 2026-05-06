chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error(error));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'download_video') {
        const { url, filename, folder } = msg;
        const fullPath = folder ? folder + filename : filename;

        chrome.downloads.download({
            url: url,
            filename: fullPath,
            conflictAction: 'uniquify'
        }, (downloadId) => {
            if (chrome.runtime.lastError) {
                console.error("Lỗi khi tải video:", chrome.runtime.lastError.message);
                sendResponse({ success: false, error: chrome.runtime.lastError.message });
            } else {
                console.log("Đã bắt đầu tải:", downloadId);
                sendResponse({ success: true, downloadId });
            }
        });
        return true; // Indicates asynchronous response
    }

    if (msg.action === 'set_expected_filename') {
        chrome.storage.local.set({ lastExpectedFilename: msg.filename });
        sendResponse({ success: true });
    }
});

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    if (item.byExtensionId) {
        suggest();
        return;
    }

    if (item.url.includes('labs.google') || item.referrer.includes('labs.google')) {
        chrome.storage.local.get(['isRunning', 'downloadFolder', 'lastExpectedFilename'], (data) => {
            if (data.isRunning) {
                const folder = data.downloadFolder ? data.downloadFolder.replace(/[:*?"<>|]/g, "") : "";

                // Dùng filename được chuyển từ content script thay vì mặc định của item
                const chosenFilename = data.lastExpectedFilename ? data.lastExpectedFilename : item.filename;
                const fullPath = folder ? folder + chosenFilename : chosenFilename;

                // Xoá ngay biến lastExpectedFilename để tránh ám sang file khác (nhất là ảnh)
                chrome.storage.local.remove('lastExpectedFilename');

                suggest({ filename: fullPath, conflictAction: 'uniquify' });
            } else {
                suggest();
            }
        });
        return true;
    } else {
        suggest();
    }
});
