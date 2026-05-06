if (typeof window.hasAutoFlowInjected === 'undefined') {
    window.hasAutoFlowInjected = true;

    let isRunning = false;

    // Gửi log về giao diện Sidebar
    function sendLog(message, type = 'info') {
        console.log(`[Content] ${message}`);
        chrome.runtime.sendMessage({ action: "ui_log", message, type });
    }

    // Lắng nghe lệnh từ sidebar.js
    sendLog("Script content.js đã được tải và chạy thành công!", 'success');

    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (msg.action === "start_auto") {
            sendLog("Đã nhận lệnh start_auto. Đọc cấu hình từ chrome.storage...", 'info');
            chrome.storage.local.get(['tasks', 'currentTaskIndex', 'isRunning', 'waitTimeSec', 'downloadFolder'], (data) => {
                if (data.isRunning) {
                    isRunning = true;
                    processNextTask(data.tasks, data.currentTaskIndex, data.waitTimeSec, data.downloadFolder);
                } else {
                    sendLog("Cảnh báo: isRunning đang là false trong storage, sẽ không chạy.", 'warn');
                }
            });
            // Gửi response về cho sidebar.js để confirm
            sendResponse({ status: "ok", message: "Content script đã nhận lệnh start_auto" });
        } else if (msg.action === "get_generation_count") {
            let count = 1;
            try {
                const buttons = document.querySelectorAll('button[aria-haspopup="menu"]');
                for (let btn of buttons) {
                    const match = btn.textContent.match(/x([1-4])/);
                    if (match) {
                        count = parseInt(match[1]);
                        break;
                    }
                }
            } catch (e) { 
                console.error("Lỗi khi quét số lượng x1-x4:", e);
            }
            sendResponse({ count: count });
            return true;
        }
    });

    // Lắng nghe sự kiện dừng khẩn cấp
    chrome.storage.onChanged.addListener((changes) => {
        if (changes.isRunning && changes.isRunning.newValue === false) {
            isRunning = false;
            console.log("🛑 Đã nhận lệnh dừng Auto Flow.");
        }
    });

    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    // Khởi tạo chạy tự động sau khi F5 tải lại trang để kiểm tra lỗi kẹt 99%
    chrome.storage.local.get(['tasks', 'isRunning', 'waitTimeSec', 'downloadFolder', 'verifyingIndex'], async (data) => {
        if (data.isRunning && data.verifyingIndex !== undefined) {
            let index = data.verifyingIndex;
            let task = data.tasks[index];
            isRunning = true;

            // Xoá index tránh vòng lặp F5 nếu khởi động lại tab bằng tay
            chrome.storage.local.remove('verifyingIndex');

            sendLog(`🔄 Trang vừa được tải lại để kiểm tra xác minh video [${index + 1}/${data.tasks.length}]. Chờ 10s để dữ liệu Media hiển thị...`, 'info');
            await sleep(10000);

            let targetVideos = [];
            const allVideos = Array.from(document.querySelectorAll('video'));
            const shortPrompt = task.prompt.length > 30 ? task.prompt.substring(0, 30) : task.prompt;

            for (let v of allVideos) {
                let parent = v.parentElement;
                let foundMatch = false;
                let isError = false;

                // Leo lên 25 cấp DOM để tìm thẻ <div> có chứa prompt hoặc image alt
                for (let i = 0; i < 25 && parent; i++) {
                    if (parent.innerText) {
                        if (parent.innerText.includes(shortPrompt)) foundMatch = true;
                        if (parent.innerText.includes('Không thành công') || parent.innerText.includes('Không tạo được')) isError = true;
                    }
                    if (task.fileName && parent.querySelector(`img[alt="${task.fileName}"]`)) {
                        foundMatch = true;
                    }
                    parent = parent.parentElement;
                }

                if (foundMatch && !isError && v.src && !targetVideos.includes(v.src)) {
                    targetVideos.push(v.src);
                }
            }

            if (targetVideos.length > 0) {
                sendLog(`✅ Phát hiện ${targetVideos.length} video của task số ${index + 1} đã được tạo thành công (Trạng thái treo ảo). Đang tải xuống...`, 'success');
                let videoIdx = 0;
                const safeOriginalName = (task.fileName || 'video').replace(/[\/\\:*?"<>|]/g, "_");
                const nameBase = safeOriginalName.replace(/\.[^/.]+$/, "");
                const safeFolder = (data.downloadFolder || "").replace(/[:*?"<>|]/g, "");

                // Tải tối đa 2 video
                for (let src of targetVideos.slice(0, 2)) {
                    videoIdx++;
                    const finalFileName = `video_${new Date().getTime()}_${videoIdx}.mp4`;

                    fetch(src)
                        .then(res => res.blob())
                        .then(blob => {
                            const urlObject = URL.createObjectURL(blob);
                            chrome.runtime.sendMessage({ action: 'download_video', url: urlObject, filename: finalFileName, folder: safeFolder });
                        })
                        .catch(err => {
                            chrome.runtime.sendMessage({ action: 'download_video', url: src, filename: finalFileName, folder: safeFolder });
                        });
                    await sleep(1000); // Cách nhau 1s để giảm tải
                }

                // Trôi qua task tiếp theo
                chrome.storage.local.set({ currentTaskIndex: index + 1 }, () => {
                    sendLog(`➡️ Đã xử lý xong video treo ảo ${index + 1}, hệ thống sẽ thực hiện tiếp video số ${index + 2}...`, 'info');
                    processNextTask(data.tasks, index + 1, data.waitTimeSec, data.downloadFolder);
                });
            } else {
                sendLog(`❌ Sau khi F5 kiểm tra, thấy video số ${index + 1} chưa được tạo thành công hoặc bị huỷ. Tiến hành TẠO LẠI từ đầu...`, 'warn');
                // Gọi lại chính hàm này với index cũ để làm lại
                processNextTask(data.tasks, index, data.waitTimeSec, data.downloadFolder);
            }
        }
    });

    // Hàm giải mã Base64 ngược lại thành File chuẩn để đẩy vào thẻ <input type="file">
    function base64ToFile(base64Data, filename, mimeType) {
        const arr = base64Data.split(',');
        const bstr = atob(arr[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) { u8arr[n] = bstr.charCodeAt(n); }
        return new File([u8arr], filename, { type: mimeType });
    }

    let downloadedVideoSrcs = new Set();
    let taskVideoCounts = {};
    let taskErrorCounts = {};
    async function scanAndProcessVideosOnce(tasks, downloadFolder) {
        try {
            // 1. Kiểm tra lỗi và xử lý retry/bỏ qua/thêm vào hàng đợi
            const retryBtns = Array.from(document.querySelectorAll('button')).filter(btn => {
                if (btn.hasAttribute('data-error-processed')) return false;
                const txt = btn.textContent;
                return txt.includes('Thử lại') || txt.includes('refresh') || btn.querySelector('i')?.textContent === 'refresh';
            });
            for (let retryBtn of retryBtns) {
                retryBtn.setAttribute('data-error-processed', 'true');
                let parent = retryBtn.parentElement;
                let matchedTask = null;
                for (let i = 0; i < 15 && parent; i++) {
                    const videoCount = parent.querySelectorAll('video').length;
                    const retryCount = Array.from(parent.querySelectorAll('button')).filter(b => b.textContent.includes('Thử lại') || b.textContent.includes('refresh') || b.querySelector('i')?.textContent === 'refresh').length;

                    if (videoCount > 1 || retryCount > 1) {
                        break;
                    }
                    if (parent.tagName === 'BODY' || parent.tagName === 'MAIN' || parent.id === 'root' || parent.tagName === 'HTML') break;
                    if (parent.querySelector('div[contenteditable="true"]') || parent.querySelector('div[data-slate-editor="true"]')) break;

                    for (const t of tasks) {
                        const shortPrompt = t.prompt.length > 30 ? t.prompt.substring(0, 30) : t.prompt;
                        const shortName = t.fileName ? t.fileName.replace(/\.[^/.]+$/, "") : "";

                        if (parent.innerText && parent.innerText.includes(shortPrompt)) {
                            matchedTask = t; break;
                        }
                        if (shortName && parent.querySelector(`img[alt*="${shortName}"]`)) {
                            matchedTask = t; break;
                        }
                    }
                    if (matchedTask) break;
                    parent = parent.parentElement;
                }

                if (matchedTask) {
                    let taskKey = matchedTask.fileName + "_" + matchedTask.prompt;
                    taskErrorCounts[taskKey] = (taskErrorCounts[taskKey] || 0) + 1;
                    sendLog(`Phát hiện lỗi tạo video cho ảnh: ${matchedTask.fileName}. Lỗi lần ${taskErrorCounts[taskKey]}`, 'warn');

                    if (taskErrorCounts[taskKey] % 2 === 1) {
                        sendLog(`👉 1/2 video bị lỗi. Bỏ qua và đợi video còn lại...`, 'info');
                    } else if (taskErrorCounts[taskKey] % 2 === 0) {
                        sendLog(`❌ Cả 2/2 video đều lỗi! Đang xem xét thêm ảnh này lại vào hàng đợi...`, 'error');
                        chrome.storage.local.get(['tasks'], (data) => {
                            let currentTasks = data.tasks || [];
                            let lastTask = currentTasks[currentTasks.length - 1];
                            if (!lastTask || lastTask.fileName !== matchedTask.fileName) {
                                currentTasks.push(JSON.parse(JSON.stringify(matchedTask)));
                                chrome.storage.local.set({ tasks: currentTasks }, () => {
                                    sendLog(`🔄 Đã thêm ${matchedTask.fileName} vào cuối hàng đợi.`, 'info');
                                });
                            }
                        });
                    }
                } else {
                    sendLog(`🔄 Phát hiện lỗi tạo video (không rõ thuộc ảnh nào). Đã tự động bấm "Thử lại"...`, 'warn');
                    retryBtn.click();
                    await sleep(1000);
                }
            }

            // 2. Tìm video mới hoàn thành
            const currentVideos = Array.from(document.querySelectorAll('video')).map(v => v.src).filter(src => src && src.startsWith('http'));
            for (const src of currentVideos) {
                if (!downloadedVideoSrcs.has(src)) {
                    downloadedVideoSrcs.add(src);

                    let matchedTask = tasks[0];
                    const vElements = Array.from(document.querySelectorAll('video')).filter(v => v.src === src);
                    let vElement = vElements.length > 0 ? vElements[0] : null;

                    if (vElement) {
                        let parent = vElement.parentElement;
                        for (let i = 0; i < 15 && parent; i++) {
                            const videoCount = parent.querySelectorAll('video').length;
                            if (videoCount > 1) break;
                            if (parent.tagName === 'BODY' || parent.tagName === 'MAIN' || parent.id === 'root' || parent.tagName === 'HTML') break;
                            if (parent.querySelector('div[contenteditable="true"]') || parent.querySelector('div[data-slate-editor="true"]')) break;

                            let tempMatch = null;
                            for (const t of tasks) {
                                const shortPrompt = t.prompt.length > 30 ? t.prompt.substring(0, 30) : t.prompt;
                                const shortName = t.fileName ? t.fileName.replace(/\.[^/.]+$/, "") : "";

                                if (parent.innerText && parent.innerText.includes(shortPrompt)) {
                                    tempMatch = t; break;
                                }
                                if (shortName && parent.querySelector(`img[alt*="${shortName}"]`)) {
                                    tempMatch = t; break;
                                }
                            }
                            if (tempMatch) {
                                matchedTask = tempMatch;
                                break;
                            }
                            parent = parent.parentElement;
                        }
                    }

                    const safeFolder = (downloadFolder || "").replace(/[:*?"<>|]/g, "");

                    sendLog(`🎉 Đã tìm thấy video mới! Đang tìm cách lấy bản 1080p...`, 'info');

                    let clicked1080p = false;
                    if (vElement) {
                        let dlMenu = null;
                        // Thử Right-Click
                        vElement.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, view: window }));
                        await sleep(600);
                        let menus = Array.from(document.querySelectorAll('[role="menuitem"]'));
                        dlMenu = menus.find(m => m.textContent.includes('Tải xuống') || m.textContent.includes('Download'));

                        if (!dlMenu) {
                            let p = vElement.parentElement;
                            let triedBtns = [];
                            for (let i = 0; i < 4; i++) {
                                if (!p) break;
                                const abstractBtns = Array.from(p.querySelectorAll('button')).filter(b => b.offsetWidth > 0 && !triedBtns.includes(b));
                                for (let b of abstractBtns) {
                                    triedBtns.push(b);
                                    b.click();
                                    await sleep(600);
                                    menus = Array.from(document.querySelectorAll('[role="menuitem"]'));
                                    dlMenu = menus.find(m => m.textContent.includes('Tải xuống') || m.textContent.includes('Download'));
                                    if (dlMenu) break;
                                }
                                if (dlMenu) break;
                                p = p.parentElement;
                            }
                        }

                        if (dlMenu) {
                            dlMenu.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true, view: window }));
                            dlMenu.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, view: window }));
                            dlMenu.click();
                            await sleep(800);

                            const resBtns = Array.from(document.querySelectorAll('[role="menuitem"]'));
                            const p1080 = resBtns.find(m => m.textContent.includes('1080p'));
                            if (p1080) {
                                sendLog(`✨ Đã tìm thấy "1080p Upscaled" của file hiện tại! Hệ thống sẽ tiến hành click.`, 'success');

                                p1080.click();
                                clicked1080p = true;
                                await sleep(3000); // Tăng thời gian chờ tránh trùng tải xuống nhanh khiến chrome drop
                            } else {
                                sendLog(`Không thấy nút 1080p, quay lại tải mặc định.`, 'warn');
                            }
                        }

                        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                        await sleep(500);
                    }

                    if (!clicked1080p) {
                        const fallbackFileName = `video_${new Date().getTime()}.mp4`;
                        sendLog(`Tiến hành tải chất lượng mặc định web...`, 'success');
                        fetch(src)
                            .then(res => res.blob())
                            .then(blob => {
                                const urlObject = URL.createObjectURL(blob);
                                chrome.runtime.sendMessage({
                                    action: 'download_video',
                                    url: urlObject,
                                    filename: fallbackFileName,
                                    folder: safeFolder
                                });
                            })
                            .catch(err => {
                                sendLog(`Lỗi fetch blob, dùng fallback URL: ${err.message}`, 'error');
                                chrome.runtime.sendMessage({
                                    action: 'download_video',
                                    url: src,
                                    filename: fallbackFileName,
                                    folder: safeFolder
                                });
                            });
                    }
                }
            }
        } catch (e) {
            // Ignore DOM errors to keep loop alive
        }
    }

    async function processNextTask(tasks, index, waitTimeSec, downloadFolder) {
        if (!isRunning) return;

        if (index >= tasks.length) {
            sendLog("🎉 Đã hoàn thành đẩy toàn bộ prompt lên máy chủ! Chuyển sang chế độ chỉ quét tải video...", 'success');
            // Dừng popup 
            chrome.runtime.sendMessage({ action: "auto_complete" });

            // Loop quét liên tục khi rảnh rỗi (đã xong hết task UI)
            while (isRunning) {
                let currentTasks = await new Promise(res => chrome.storage.local.get('tasks', data => res(data.tasks || [])));
                await scanAndProcessVideosOnce(currentTasks, downloadFolder);
                await sleep(5000);

                // Kiểm tra xem có task nào vừa được add thêm vì lỗi 2/2 không
                let currentIdx = await new Promise(res => chrome.storage.local.get('currentTaskIndex', data => res(data.currentTaskIndex || 0)));
                if (currentTasks.length > currentIdx) {
                    sendLog("Có ảnh cần tạo lại do lỗi đúp. Quay lại vòng upload...", 'info');
                    processNextTask(currentTasks, currentIdx, waitTimeSec, downloadFolder);
                    return;
                }
            }
            return;
        }

        const task = tasks[index];
        sendLog(`\n⏳ --- ĐANG XỬ LÝ TÁC VỤ ${index + 1}/${tasks.length} ---`, 'info');
        sendLog(`File/Tên: ${task.fileName} | Prompt: ${task.prompt} | Loai: ${task.taskType || 'video'}`, 'info');

        if (task.taskType === 'image') {
            await processImageTask(task, index, tasks, waitTimeSec, downloadFolder);
            return;
        }

        try {
            // -------------------------------------------------------------
            // FLOW-1: CLICK NÚT "BẮT ĐẦU" (HOẶC NÚT MỞ PANEL UPLOAD)
            // -------------------------------------------------------------
            sendLog("👉 Flow-1: Tìm và click nút Bắt đầu...", 'info');
            const startBtns = Array.from(document.querySelectorAll('div[type="button"], button'));
            const startBtn = startBtns.find(el => el.textContent.trim().includes('Bắt đầu'));

            if (startBtn) {
                sendLog("Đã tìm thấy nút Bắt đầu, đang tiến hành click...", 'info');
                startBtn.click();
                await sleep(2000);
            } else {
                sendLog("Cảnh báo: Không tìm thấy nút Bắt đầu, có thể giao diện đã mở sẵn hoặc bị thay đổi.", 'warn');
            }

            // -------------------------------------------------------------
            // FLOW-2: TẢI ẢNH LÊN TỪ MÁY TÍNH
            // -------------------------------------------------------------
            sendLog("👉 Flow-2: Đang tiêm file ảnh vào hệ thống...", 'info');
            const fileInputs = document.querySelectorAll('input[type="file"]');

            if (fileInputs.length > 0) {
                const myFile = base64ToFile(task.base64, task.fileName, task.fileType);
                const dataTransfer = new DataTransfer();
                dataTransfer.items.add(myFile);

                // Bắn event change cho tất cả thẻ input file (để chắc ăn nếu cái nào là hàng thật)
                fileInputs.forEach((input, idx) => {
                    input.files = dataTransfer.files;
                    input.dispatchEvent(new Event('change', { bubbles: true }));
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                });

                sendLog("Đã tiêm ảnh thành công. Chờ hệ thống xử lý upload ảnh lên mây (8s). Việc này cần làm chậm để máy chủ nhận diện...", 'info');
                await sleep(8000);
            } else {
                sendLog("Lỗi: Không tìm thấy input upload ảnh ẩn trên giao diện!", 'error');
            }

            // -------------------------------------------------------------
            // FLOW-3: TÌM VÀ CLICK CHỌN ẢNH VỪA TẢI LÊN TRONG THƯ VIỆN
            // -------------------------------------------------------------
            sendLog("👉 Flow-3: Đang tìm và click chọn ảnh vừa tải...", 'info');
            let imgElement = null;

            // Thử tìm ô search để gõ tên file ảnh
            let searchInput = document.querySelector('input[placeholder*="Tìm kiếm"], input[placeholder*="search" i]');
            if (!searchInput) {
                const searchInputs = Array.from(document.querySelectorAll('input[type="text"], input[type="search"]'));
                searchInput = searchInputs.find(input => {
                    const p = (input.placeholder || '').toLowerCase();
                    return p.includes('search') || p.includes('tìm') || p.includes('tên');
                });
            }

            // Tạo tên ảnh để search
            const searchKeyword = task.fileName;

            if (searchInput) {
                sendLog(`Đã tìm thấy ô tìm kiếm, tiến hành gõ đầy đủ tên: ${searchKeyword}...`, 'info');
                try {
                    searchInput.scrollIntoView({ block: 'center' });
                    searchInput.click();
                    searchInput.focus();
                } catch (e) { }

                const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;

                // 1. Clear text trước
                if (nativeInputValueSetter) nativeInputValueSetter.call(searchInput, "");
                searchInput.dispatchEvent(new Event('input', { bubbles: true }));

                // 2. Điền tên đầy đủ để hệ thống filter chính xác ảnh đầu tiên
                if (nativeInputValueSetter) {
                    nativeInputValueSetter.call(searchInput, searchKeyword);
                } else {
                    searchInput.value = searchKeyword;
                }

                // Bắn sự kiện thay đổi
                searchInput.dispatchEvent(new Event('input', { bubbles: true }));
                searchInput.dispatchEvent(new Event('change', { bubbles: true }));

                // === Vòng lặp chờ ảnh load trả về từ kết quả tìm kiếm ===
                sendLog(`Đang đợi ảnh "${searchKeyword}" hiển thị và load xong...`, 'info');
                let imageLoaded = false;
                for (let i = 0; i < 30; i++) {
                    await sleep(500); // Kiểm tra mỗi 0.5s, tối đa 15s
                    // Tìm tất cả ảnh đang có trên màn hình (thường là trong ds grid)
                    // Ta có thể tìm dựa trên Alt text hoặc chỉ cần có ảnh mới xuất hiện
                    let imgs = Array.from(document.querySelectorAll('img')).filter(img => {
                        return img.alt && img.alt.includes(searchKeyword);
                    });

                    // Nếu web đổi đuôi mở rộng trong alt (như .jpg), thử tìm lỏng hơn
                    if (imgs.length === 0) {
                        const keywordNoExt = searchKeyword.substring(0, searchKeyword.lastIndexOf('.'));
                        imgs = Array.from(document.querySelectorAll('img')).filter(img => img.alt && img.alt.includes(keywordNoExt));
                    }

                    // Nếu vẫn không có, lấy tạm hình đầu tiên trong danh sách grid có thể là ảnh vừa tìm
                    if (imgs.length === 0) {
                        const gridImgs = document.querySelectorAll('[data-radix-collection-item] img');
                        if (gridImgs.length > 0) imgs = [gridImgs[0]];
                    }

                    if (imgs.length > 0) {
                        const targetImg = imgs[0];
                        // Kiểm tra ảnh thực sự đã load (complete property)
                        if (targetImg.complete && targetImg.naturalWidth > 0) {
                            imageLoaded = true;
                            // Highlight tạm nó để user thấy trên giao diện
                            targetImg.style.border = "3px solid green";
                            break;
                        }
                    }
                }

                if (imageLoaded) {
                    sendLog(`Ảnh đã load xong! Chuẩn bị ấn ENTER...`, 'success');
                } else {
                    sendLog(`Lệnh tìm kiếm có vẻ quá lâu hoặc ảnh chưa load. Sẽ thử ấn ENTER...`, 'warn');
                }
                await sleep(500); // Wait 0.5s sau khi load xong để UI ổn định

                sendLog(`Đang chọn ảnh tham chiếu bằng phím ENTER...`, 'info');

                // Radix UI thường hỗ trợ điều hướng bằng phím.
                // 1. Nhấn phím Mũi tên xuống để active item đầu tiên trong danh sách ảo
                searchInput.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 }));
                searchInput.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 }));

                await sleep(400); // Chờ DOM focus sau ArrowDown

                // 2. Nhấn phím Enter để chọn mục đang được active
                const activeEl = document.activeElement || searchInput;
                activeEl.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 13 }));
                activeEl.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 13 }));

                sendLog("Đã gửi phím Enter để chọn ảnh thành công.", 'success');
                await sleep(4000); // Tăng lượng thời gian chờ để React cập nhật Context State
            } else {
                sendLog(`Không tìm thấy ô tìm kiếm để gửi phím Enter! Sẽ bỏ qua và đi tiếp.`, 'warn');
                await sleep(2000);
            }

            // -------------------------------------------------------------
            // FLOW-4: NHẬP PROMPT VÀ BẤM SUBMIT
            // -------------------------------------------------------------
            sendLog("👉 Flow-4: Điền Prompt và bấm Tạo...", 'info');
            const slateEditor = document.querySelector('div[data-slate-editor="true"], div[contenteditable="true"]');

            if (slateEditor) {
                sendLog("Đã tìm thấy ô nhập Prompt, bắt đầu điền...", 'info');
                // 1. Mô phỏng Click và Focus
                slateEditor.click();
                slateEditor.focus();
                await sleep(500);

                // 2. Chuyển Selection (con trỏ chuột) vào bên trong Element để Slate nhận diện
                const selection = window.getSelection();
                const range = document.createRange();
                range.selectNodeContents(slateEditor);
                range.collapse(false); // Di chuyển trỏ chuột xuống cuối cùng
                selection.removeAllRanges();
                selection.addRange(range);
                await sleep(200);

                // 3. Đánh lừa Slate bằng các luồng sự kiện đa cấp
                const dt = new DataTransfer();
                dt.setData('text/plain', task.prompt);

                // Paste event cho Slate bắt
                slateEditor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));

                // BeforeInput cho các cơ chế mới của Slate
                slateEditor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: task.prompt, bubbles: true, cancelable: true }));

                // Thực thi gốc của trình duyệt
                document.execCommand('insertText', false, task.prompt);

                // Báo hiệu thay đổi cho ReactJS
                slateEditor.dispatchEvent(new Event('input', { bubbles: true }));

                sendLog("Đã gõ/paste xong Prompt!", 'success');
                await sleep(3500); // Đợi hệ thống nhận toàn bô chữ và lưu lại state React
            } else {
                sendLog("Lỗi: Không tìm thấy ô nhập Prompt!", 'error');
            }

            // Ghi nhận danh sách video trước khi Tạo
            const priorVideos = new Set(Array.from(document.querySelectorAll('video')).map(v => v.src).filter(src => src));

            // Tìm và bấm nút "Tạo"
            const finalBtns = Array.from(document.querySelectorAll('button'));
            const submitBtn = finalBtns.find(el => {
                const iTag = el.querySelector('i');
                const span = el.querySelector('span');
                const iconTxt = iTag ? iTag.textContent.trim() : '';
                const spanTxt = span ? span.textContent.trim() : '';
                const btnTxt = el.textContent.trim();

                if (iconTxt === 'add_2' || iconTxt === 'add') return false;
                if (iconTxt === 'arrow_forward' || iconTxt === 'send') return true;
                if (spanTxt === 'Tạo' || btnTxt === 'Tạo') return true;

                return false;
            });
            if (submitBtn && !submitBtn.disabled) {
                sendLog("TÌM THẤY NÚT TẠO, chuẩn bị bấm...", 'info');
                submitBtn.focus();
                await sleep(1000); // Khựng lại 1 nhịp đảm bảo State cuối cùng của ảnh + prompt đã được nối với nhau
                submitBtn.click();
                sendLog(`🚀 Đã bấm TẠO thành công!`, 'success');
            } else {
                sendLog("Nút TẠO đang bị vô hiệu hóa hoặc không tìm thấy. Thử các thẻ khác...", 'warn');
                const allTạo = Array.from(document.querySelectorAll('div, span, button')).filter(e => e.textContent.trim() === 'Tạo' && e.offsetHeight > 0);
                if (allTạo.length > 0) {
                    sendLog("Đã tìm thấy nút Tạo dự phòng dạng khác, đang click!", 'success');
                    allTạo[allTạo.length - 1].click();
                    sendLog(`🚀 Đã bấm TẠO thành công!`, 'info');
                } else {
                    sendLog("Lỗi: Hoàn toàn KHÔNG tìm thấy nút Tạo.", 'error');
                }
            }

            // -------------------------------------------------------------
            // ĐỢI 10 GIÂY VÀ CHUYỂN QUA FILE MỚI ĐỂ TIẾT KIỆM THỜI GIAN
            // -------------------------------------------------------------
            sendLog(`✅ Đã gửi xong Prompt cho server. Đang quét tìm các video đã tạo xong (để lấy 1080p)...`, 'info');

            // THỰC HIỆN TÌM/TẢI VIDEO ĐỘC QUYỀN SAU KHI GỬI PROMPT ĐỂ TRÁNH GIÁN ĐOẠN GIAO DIỆN
            await scanAndProcessVideosOnce(tasks, downloadFolder);

            sendLog(`⏳ Chờ 10 giây trước khi tiếp tục chu kỳ chèn ảnh tiếp theo...`, 'warn');
            await sleep(10000);

            // Sau khi chờ xong (hoặc thành công), tự động gọi đệ quy để chạy Video tiếp theo
            if (isRunning) {
                chrome.storage.local.set({ currentTaskIndex: index + 1 }, () => {
                    chrome.storage.local.get(['tasks'], (data) => {
                        processNextTask(data.tasks || tasks, index + 1, waitTimeSec, downloadFolder);
                    });
                });
            }

        } catch (error) {
            sendLog(`Lỗi rủi ro trong quá trình chạy: ${error.message}. Tự động chuyển qua file kế...`, 'error');
            if (isRunning) {
                chrome.storage.local.set({ currentTaskIndex: index + 1 }, () => {
                    chrome.storage.local.get(['tasks'], (data) => {
                        processNextTask(data.tasks || tasks, index + 1, waitTimeSec, downloadFolder);
                    });
                });
            }
        }
    }
    async function processImageTask(task, index, tasks, waitTimeSec, downloadFolder) {
        try {
            sendLog("👉 Flow-Image: Điền Prompt và bấm Tạo...", 'info');
            const slateEditor = document.querySelector('div[data-slate-editor="true"], div[contenteditable="true"]');

            if (slateEditor) {
                // 1. Mô phỏng Click và Focus
                slateEditor.scrollIntoView({ behavior: 'smooth', block: 'center' });
                await sleep(500);
                slateEditor.click();
                slateEditor.focus();
                await sleep(500);

                // Xoá nội dung cũ
                document.execCommand('selectAll', false, null);
                document.execCommand('delete', false, null);
                await sleep(200);

                // 2. Chuyển Selection vào bên trong
                const selection = window.getSelection();
                const range = document.createRange();
                range.selectNodeContents(slateEditor);
                range.collapse(false);
                selection.removeAllRanges();
                selection.addRange(range);
                await sleep(200);

                // 3. Fake paste event
                const dt = new DataTransfer();
                dt.setData('text/plain', task.prompt);
                slateEditor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
                slateEditor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: task.prompt, bubbles: true, cancelable: true }));
                document.execCommand('insertText', false, task.prompt);
                slateEditor.dispatchEvent(new Event('input', { bubbles: true }));

                sendLog("Đã gõ/paste xong Prompt tạo ảnh!", 'success');
                await sleep(2000);
            } else {
                sendLog("Lỗi: Không tìm thấy ô nhập Prompt!", 'error');
            }

            // Đánh dấu TẤT CẢ ảnh cũ hiện có trên màn hình để không bị nhận nhầm
            Array.from(document.querySelectorAll('img[alt*="Hình ảnh được tạo"]')).forEach(img => {
                if (!img.hasAttribute('data-autoflow-downloaded')) {
                    img.setAttribute('data-autoflow-downloaded', 'old');
                }
            });

            // Tìm và bấm nút "Tạo"
            const finalBtns = Array.from(document.querySelectorAll('button'));
            const submitBtn = finalBtns.find(el => {
                const iTag = el.querySelector('i');
                const span = el.querySelector('span');
                const iconTxt = iTag ? iTag.textContent.trim() : '';
                const spanTxt = span ? span.textContent.trim() : '';
                const btnTxt = el.textContent.trim();

                if (iconTxt === 'add_2' || iconTxt === 'add') return false;
                if (iconTxt === 'arrow_forward' || iconTxt === 'send') return true;
                if (spanTxt === 'Tạo' || btnTxt === 'Tạo') return true;

                return false;
            });

            if (submitBtn && !submitBtn.disabled) {
                submitBtn.focus();
                await sleep(1000);
                submitBtn.click();
                sendLog(`🚀 Đã bấm TẠO ẢNH thành công!`, 'success');
            } else {
                const allTạo = Array.from(document.querySelectorAll('div, span, button')).filter(e => e.textContent.trim() === 'Tạo' && e.offsetHeight > 0);
                if (allTạo.length > 0) {
                    allTạo[allTạo.length - 1].click();
                    sendLog(`🚀 Đã bấm TẠO ẢNH thành công (nút dự phòng)!`, 'info');
                } else {
                    sendLog("Lỗi: Hoàn toàn KHÔNG tìm thấy nút Tạo.", 'error');
                }
            }

            // Chờ ảnh load
            sendLog(`✅ Đã gửi xong Prompt. Đang đợi máy chủ tạo ảnh (Có thể mất 20-40s)...`, 'info');
            let imgCreated = false;
            let targetImgParent = null;

            for (let i = 0; i < waitTimeSec; i++) {
                await sleep(1000);
                // Tìm ảnh KHÔNG có đánh dấu data-autoflow-downloaded
                let currentImgs = Array.from(document.querySelectorAll('img[alt*="Hình ảnh được tạo"]')).filter(img => !img.hasAttribute('data-autoflow-downloaded'));
                
                if (currentImgs.length > 0) {
                    let newImg = currentImgs[0];
                    // Kiểm tra ảnh đã load xong chưa
                    if (newImg.complete && newImg.naturalWidth > 0) {
                        imgCreated = true;
                        newImg.setAttribute('data-autoflow-downloaded', 'new');
                        // Lấy thẻ div item chứa nút 3 chấm
                        targetImgParent = newImg.closest('[data-radix-collection-item]') || newImg.parentElement.parentElement.parentElement;
                        break;
                    }
                }
            }

            if (imgCreated && targetImgParent) {
                sendLog(`🎉 Đã tạo ảnh thành công! Đang tiến hành tải xuống (1K Kích thước gốc)...`, 'success');
                await downloadImageFromNode(targetImgParent, task, downloadFolder);
            } else {
                sendLog(`❌ Hết thời gian chờ mà chưa thấy ảnh tạo ra. Chuyển qua task tiếp theo...`, 'error');
            }

            sendLog(`⏳ Chờ 3 giây trước khi tiếp tục...`, 'warn');
            await sleep(3000);

            if (isRunning) {
                chrome.storage.local.set({ currentTaskIndex: index + 1 }, () => {
                    chrome.storage.local.get(['tasks'], (data) => {
                        processNextTask(data.tasks || tasks, index + 1, waitTimeSec, downloadFolder);
                    });
                });
            }

        } catch (error) {
            sendLog(`Lỗi rủi ro trong quá trình tạo ảnh: ${error.message}. Tự động chuyển qua file kế...`, 'error');
            if (isRunning) {
                chrome.storage.local.set({ currentTaskIndex: index + 1 }, () => {
                    chrome.storage.local.get(['tasks'], (data) => {
                        processNextTask(data.tasks || tasks, index + 1, waitTimeSec, downloadFolder);
                    });
                });
            }
        }
    }

    async function downloadImageFromNode(node, task, downloadFolder) {
        const safeFolder = (downloadFolder || "").replace(/[:*?"<>|]/g, "");
        const fallbackFileName = `${task.fileName}.jpg`;
        
        // Kích hoạt giả lập hover để React render nút 3 chấm
        const hoverEvents = ['pointerover', 'pointerenter', 'mouseover', 'mouseenter'];
        hoverEvents.forEach(type => {
            node.dispatchEvent(new MouseEvent(type, { bubbles: true, view: window, cancelable: true }));
            let img = node.querySelector('img');
            if (img) img.dispatchEvent(new MouseEvent(type, { bubbles: true, view: window, cancelable: true }));
        });
        await sleep(1000);
        
        let moreBtn = Array.from(node.querySelectorAll('button')).find(b => b.textContent.includes('Khác') || (b.querySelector('i') && b.querySelector('i').textContent.includes('more_vert')));
        
        if (!moreBtn) {
            moreBtn = Array.from(document.querySelectorAll('button')).find(b => {
                const bRect = b.getBoundingClientRect();
                if (bRect.width === 0 || bRect.height === 0) return false;
                return b.textContent.includes('Khác') || (b.querySelector('i') && b.querySelector('i').textContent.includes('more_vert'));
            });
        }
        
        if (moreBtn) {
            moreBtn.click();
            await sleep(1000);
            
            let menus = Array.from(document.querySelectorAll('[role="menuitem"]'));
            let k1Btn = menus.find(m => m.textContent.includes('1K') || m.textContent.includes('Kích thước gốc') || m.textContent.includes('Tải xuống'));
            
            if (k1Btn) {
                sendLog(`✨ Đã tìm thấy tùy chọn tải "1K Kích thước gốc"!`, 'success');
                chrome.storage.local.set({ lastExpectedFilename: fallbackFileName }, () => {
                    k1Btn.click();
                });
                await sleep(3000);
            } else {
                downloadFallback(node, fallbackFileName, safeFolder);
            }
        } else {
            sendLog("Không tìm thấy nút 3 chấm (Khác). Đang thử tải trực tiếp...", 'warn');
            downloadFallback(node, fallbackFileName, safeFolder);
        }
    }

    function downloadFallback(node, fallbackFileName, safeFolder) {
        let img = node.tagName === 'IMG' ? node : node.querySelector('img');
        if (img && img.src) {
            sendLog(`Tiến hành fetch file trực tiếp từ src ảnh...`, 'info');
            fetch(img.src)
                .then(res => res.blob())
                .then(blob => {
                    const urlObject = URL.createObjectURL(blob);
                    chrome.runtime.sendMessage({
                        action: 'download_video',
                        url: urlObject,
                        filename: fallbackFileName,
                        folder: safeFolder
                    });
                })
                .catch(e => sendLog(`Lỗi fetch ảnh: ${e.message}`, 'error'));
        } else {
            sendLog(`Lỗi: Không tìm thấy src ảnh để tải!`, 'error');
        }
    }
} // End wrapper