let globalQueue = [];

document.getElementById('runMode').addEventListener('change', (e) => {
    const mode = e.target.value;
    const imgContainer = document.getElementById('imageInputContainer');
    const note = document.getElementById('instructionNote');
    if (mode === 'image') {
        imgContainer.style.display = 'none';
        note.innerHTML = `1. Nhập <b>Prompt</b> (Mỗi dòng 1 prompt).<br>2. Ấn <b>Thêm vào hàng đợi</b>.`;
    } else {
        imgContainer.style.display = 'block';
        note.innerHTML = `1. <b>Chọn nhiều file ảnh</b> từ máy tính.<br>2. Nhập <b>Prompt</b> (Mỗi dòng 1 prompt).<br>3. Ấn <b>Thêm vào hàng đợi</b>.`;
    }
});

// Chạy luôn sự kiện này một lần để UI hiển thị đúng theo giá trị mặc định (Tạo Ảnh)
document.getElementById('runMode').dispatchEvent(new Event('change'));

// Hàm hỗ trợ in Log trực tiếp ra UI của Extension
function logToUI(msg, type = 'info') {
    const logDisplay = document.getElementById('logDisplay');
    const time = new Date().toLocaleTimeString('vi-VN');
    const div = document.createElement('div');
    if (type === 'error') div.className = 'log-error';
    else if (type === 'warn') div.className = 'log-warn';
    else div.className = 'log-info';

    div.textContent = `[${time}] ${msg}`;
    logDisplay.appendChild(div);
    // Cuộn xuống dòng mới nhất
    logDisplay.scrollTop = logDisplay.scrollHeight;
    console.log(`[Sidebar UI Log] ${msg}`);
}

// Lắng nghe Message Log từ content.js gửi về
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === "ui_log") {
        logToUI(msg.message, msg.type);
    }

    // Nếu hoàn thành sạch sẽ, hiển thị trạng thái đã hoàn thành
    if (msg.action === "auto_complete") {
        document.getElementById('status').innerText = "Trạng thái: Đã hoàn thành toàn bộ hàng đợi.";
    }
});

function getBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
    });
}

function renderQueue() {
    const tbody = document.getElementById('queueBody');
    tbody.innerHTML = '';

    if (globalQueue.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#64748b;font-style:italic;">Chưa có dữ liệu</td></tr>';
        return;
    }

    globalQueue.forEach((task, index) => {
        const tr = document.createElement('tr');
        const imgDisplay = task.base64 ? `<img src="${task.base64}" style="width: 40px; height: 40px; object-fit: cover; border-radius: 4px;">` : `<div style="width: 40px; height: 40px; background:#334155; color:#fff; display:flex; align-items:center; justify-content:center; border-radius:4px; font-size: 10px;">IMG</div>`;
        tr.innerHTML = `
            <td>${index + 1}</td>
            <td>${imgDisplay}</td>
            <td title="${task.fileName}">${task.fileName.length > 20 ? task.fileName.substring(0, 20) + '...' : task.fileName}</td>
            <td class="prompt-cell" title="${task.prompt}">${task.prompt}</td>
        `;
        tbody.appendChild(tr);
    });
}

document.getElementById('addToQueueBtn').addEventListener('click', async () => {
    const mode = document.getElementById('runMode').value;
    const fileInput = document.getElementById('imageInput');
    const promptText = document.getElementById('promptList').value;

    const prompts = promptText
        .split('\n')
        .map(p => p.trim())
        .filter(p => p !== '');

    if (prompts.length === 0) {
        alert("Vui lòng nhập ít nhất 1 prompt!");
        return;
    }

    // Lấy số lượng output từ web (x1, x2, x3, x4)
    let genCount = 1;
    try {
        const tabs = await new Promise(res => chrome.tabs.query({ active: true, currentWindow: true }, res));
        if (tabs && tabs.length > 0) {
            const response = await new Promise(res => {
                chrome.tabs.sendMessage(tabs[0].id, { action: "get_generation_count" }, (r) => {
                    if (chrome.runtime.lastError) {
                        res(null);
                    } else {
                        res(r);
                    }
                });
            });
            if (response && response.count) {
                genCount = response.count;
            }
        }
    } catch (e) {
        console.error("Lỗi khi lấy count:", e);
    }

    if (mode === 'video') {
        if (fileInput.files.length === 0) {
            alert("Vui lòng chọn ít nhất 1 ảnh từ máy tính!");
            return;
        }

        if (prompts.length !== fileInput.files.length) {
            alert(`Lỗi Mismatch: Chọn ${fileInput.files.length} ảnh nhưng nhập ${prompts.length} prompts.`);
            return;
        }

        logToUI(`Đang đưa ${fileInput.files.length * genCount} mục video vào hàng đợi (Cấu hình x${genCount})...`, 'info');

        for (let i = 0; i < fileInput.files.length; i++) {
            const file = fileInput.files[i];
            const base64Data = await getBase64(file);
            for (let c = 0; c < genCount; c++) {
                globalQueue.push({
                    taskType: 'video',
                    fileName: file.name,
                    fileType: file.type,
                    base64: base64Data,
                    prompt: prompts[i]
                });
            }
        }
    } else if (mode === 'image') {
        logToUI(`Đang đưa ${prompts.length * genCount} mục tạo ảnh vào hàng đợi (Cấu hình x${genCount})...`, 'info');
        prompts.forEach((prompt, index) => {
            for (let c = 0; c < genCount; c++) {
                globalQueue.push({
                    taskType: 'image',
                    fileName: `Image_Task_${new Date().getTime()}_${index}_${c}`,
                    prompt: prompt
                });
            }
        });
    }

    // Clear input sau khi đưa vào queue
    fileInput.value = '';
    document.getElementById('promptList').value = '';
    renderQueue();
    logToUI(`Đã thêm thành công! Tổng hàng đợi hiện tại: ${globalQueue.length}`, 'success');
});

document.getElementById('clearQueueBtn').addEventListener('click', () => {
    globalQueue = [];
    renderQueue();
    logToUI('Đã xóa trắng hàng đợi!', 'warn');
});

document.getElementById('useCustomFolder').addEventListener('change', (e) => {
    const folderInput = document.getElementById('downloadFolder');
    if (e.target.checked) {
        folderInput.disabled = false;
        folderInput.style.opacity = '1';
    } else {
        folderInput.disabled = true;
        folderInput.style.opacity = '0.5';
    }
});

document.getElementById('startBtn').addEventListener('click', () => {
    if (globalQueue.length === 0) {
        alert("Hàng đợi đang trống. Hãy thêm ảnh và prompt trước.");
        return;
    }

    let waitTime = parseInt(document.getElementById('waitTime').value) || 90;
    let downloadFolder = "";
    if (document.getElementById('useCustomFolder').checked) {
        downloadFolder = document.getElementById('downloadFolder').value.trim();
        if (downloadFolder && !downloadFolder.endsWith('/')) {
            downloadFolder += '/';
        }
    }

    logToUI(`Bắt đầu xử lý hàng đợi (${globalQueue.length} video). Tối đa chờ ${waitTime}s/video. Thư mục: ${downloadFolder || 'Mặc định'}`, 'info');
    document.getElementById('status').innerText = "Trạng thái: Đang chạy Auto...";

    chrome.storage.local.set({
        tasks: globalQueue,
        waitTimeSec: waitTime,
        downloadFolder: downloadFolder,
        currentTaskIndex: 0,
        isRunning: true
    }, () => {
        if (chrome.runtime.lastError) {
            logToUI(`Lỗi khi lưu dữ liệu: ${chrome.runtime.lastError.message}`, 'error');
            return;
        }

        // Clear danh sách Queue UI bên này để biểu thị đã tống đi
        globalQueue = [];
        renderQueue();

        chrome.tabs.query({ active: true, lastFocusedWindow: true }, async (tabs) => {
            if (tabs.length === 0) {
                logToUI("Lỗi: Không tìm thấy active tab!", 'error');
                return;
            }

            const activeTab = tabs[0];
            try {
                await chrome.scripting.executeScript({
                    target: { tabId: activeTab.id },
                    files: ['content.js']
                });
            } catch (err) {
                logToUI(`Tiêm Script cảnh báo: ${err.message}`, 'warn');
            }

            chrome.tabs.sendMessage(activeTab.id, { action: "start_auto" }, (response) => {
                if (chrome.runtime.lastError) {
                    logToUI(`Lỗi gửi message: ${chrome.runtime.lastError.message}`, 'error');
                } else {
                    logToUI("Gửi lệnh cho Content Script thành công!", 'info');
                }
            });
        });
    });
});

document.getElementById('stopBtn').addEventListener('click', () => {
    chrome.storage.local.set({ isRunning: false }, () => {
        document.getElementById('status').innerText = "Trạng thái: Đã dừng khẩn cấp.";
        logToUI("Lệnh Dừng đã được bắn. Sẽ ngắt ở chu kỳ chờ tiếp theo.", 'error');
    });
});

// Cập nhật tiến trình hiện tại từ storage
function updateProgressDisplay() {
    chrome.storage.local.get(['tasks', 'currentTaskIndex', 'isRunning'], (data) => {
        const progressDisplay = document.getElementById('progressDisplay');
        if (!progressDisplay) return;

        if (!data.isRunning || !data.tasks || data.tasks.length === 0) {
            progressDisplay.innerHTML = "Chưa có tiến trình nào đang chạy.";
            return;
        }

        const total = data.tasks.length;
        const currentIdx = data.currentTaskIndex || 0;

        if (currentIdx >= total) {
            progressDisplay.innerHTML = `Đã hoàn thành ${total}/${total} ảnh.\nĐang trong chế độ chờ tải video.`;
            return;
        }

        const currentTask = data.tasks[currentIdx];
        const nextTask = (currentIdx + 1 < total) ? data.tasks[currentIdx + 1] : null;
        const lastTask = data.tasks[total - 1];

        let html = `<strong style="color: #60a5fa;">Tiến độ:</strong> Đang xử lý ${currentIdx + 1}/${total} ảnh\n`;
        html += `\n<strong style="color: #fbbf24;">▶ Ảnh hiện tại:</strong> ${currentTask.fileName}\n`;
        if (nextTask) {
            html += `<strong style="color: #cbd5e1;">⏩ Ảnh tiếp theo:</strong> ${nextTask.fileName}\n`;
        } else {
            html += `<strong style="color: #cbd5e1;">⏩ Ảnh tiếp theo:</strong> (Không có)\n`;
        }

        if (total > 0) {
            html += `<strong style="color: #a3e635;">⏭ Ảnh cuối cùng:</strong> ${lastTask.fileName}\n`;
        }

        progressDisplay.innerHTML = html;
    });
}

// Lắng nghe thay đổi trên storage để tự động cập nhật
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.currentTaskIndex || changes.tasks || changes.isRunning)) {
        updateProgressDisplay();
    }
});

// Chạy luôn lúc load sidebar
updateProgressDisplay();