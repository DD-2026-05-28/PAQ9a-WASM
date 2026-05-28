const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('fileInput');
    const dirPickerBtn = document.getElementById('dirPickerBtn');
    const dirTargetPrompt = document.getElementById('dirTargetPrompt');
    const decompressBtn = document.getElementById('decompressBtn');
    const statusWrapper = document.getElementById('statusWrapper');
    const statusMessage = document.getElementById('statusMessage');
    const progressBar = document.getElementById('progressBar');
    const terminalConsole = document.getElementById('terminalConsole');

    let targetFileObject = null;
    let directoryHandle = null;

    function logToScreen(text, className = '') {
        const line = document.createElement('div');
        line.className = `terminal-line ${className}`;
        line.textContent = text;
        terminalConsole.appendChild(line);
        terminalConsole.scrollTop = terminalConsole.scrollHeight;
    }

    function setProgress(pct, statusText, color = 'var(--accent)') {
        progressBar.style.width = `${pct}%`;
        progressBar.style.backgroundColor = color;
        statusMessage.textContent = statusText;
    }

    function validateExecutionState() {
        if (targetFileObject && directoryHandle) {
            decompressBtn.disabled = false;
        } else {
            decompressBtn.disabled = true;
        }
    }

    dirPickerBtn.addEventListener('click', async () => {
        try {
            directoryHandle = await window.showDirectoryPicker({
                mode: 'readwrite'
            });
            dirTargetPrompt.innerHTML = `Target: <strong style="color:var(--success);">${directoryHandle.name}/</strong>`;
            logToScreen(`[SYSTEM] OS Local I/O Pipeline authorized successfully for directory: /${directoryHandle.name}`, 'success');
            validateExecutionState();
        } catch (err) {
            logToScreen(`[ERROR] Directory authorization rejected: ${err.message}`, 'err');
        }
    });

    function handleFileSelection(file) {
        if (!file) return;
        targetFileObject = file;
        document.getElementById('uploadPrompt').innerHTML = `Mounted: <strong>${file.name}</strong> (${(file.size / 1024).toFixed(2)} KiB)`;
        logToScreen(`[SYSTEM] Source asset archive [${file.name}] pushed into operational staging workspace.`, 'system');
        validateExecutionState();
    }

    dropZone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => handleFileSelection(e.target.files[0]));
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.style.borderColor = 'var(--accent)'; });
    dropZone.addEventListener('dragleave', () => { dropZone.style.borderColor = 'var(--border-color)'; });
    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--border-color)';
        handleFileSelection(e.dataTransfer.files[0]);
    });

    function createWorkerBlobURL() {
        const workerCode = `
            self.onmessage = async function(e) {
                const { archiveBuffer, vfsName, hostOrigin } = e.data;
                try {
                    self.postMessage({ type: 'status', pct: 15, text: 'Instantiating isolated execution context...' });
                    importScripts(hostOrigin + 'paq9a.js');
                    
                    if (typeof createPaq9aModule !== 'function') {
                        throw new Error("createPaq9aModule factory descriptor missing in paq9a.js");
                    }

                    const wasmModuleInstance = await createPaq9aModule({
                        locateFile: function(path, prefix) {
                            if (path.endsWith('.wasm')) {
                                return hostOrigin + path;
                            }
                            return prefix + path;
                        },
                        print: function(data) { self.postMessage({ type: 'log', text: data }); },
                        printErr: function(data) { self.postMessage({ type: 'logErr', text: data }); }
                    });

                    self.postMessage({ type: 'status', pct: 30, text: 'Writing package imaging to sandbox...' });
                    wasmModuleInstance.FS.writeFile(vfsName, new Uint8Array(archiveBuffer));

                    self.postMessage({ type: 'status', pct: 50, text: 'Executing background decompression engine...' });
                    wasmModuleInstance.callMain(['x', vfsName]);

                    self.postMessage({ type: 'status', pct: 85, text: 'Filtering system descriptors...' });
                    
                    try {
                        wasmModuleInstance.FS.unlink(vfsName);
                    } catch(ex){}

                    function scanAndPushFiles(dirPath) {
                        let items = wasmModuleInstance.FS.readdir(dirPath);
                        for (const item of items) {
                            if (item === '.' || item === '..' || item === 'dev' || item === 'proc' || item === 'sys') continue;
                            const fullPath = dirPath === '.' ? item : dirPath + '/' + item;
                            const stat = wasmModuleInstance.FS.stat(fullPath);
                            
                            if (wasmModuleInstance.FS.isDir(stat.mode)) {
                                scanAndPushFiles(fullPath);
                            } else {
                                self.postMessage({ type: 'status', pct: 90, text: 'Streaming file node: ' + item });
                                const rawData = wasmModuleInstance.FS.readFile(fullPath);
                                const transferBuffer = rawData.buffer.slice(rawData.byteOffset, rawData.byteOffset + rawData.byteLength);
                                
                                self.postMessage({
                                    type: 'file_chunk',
                                    path: fullPath,
                                    name: item,
                                    data: transferBuffer
                                }, [transferBuffer]);

                                wasmModuleInstance.FS.unlink(fullPath);
                            }
                        }
                    }
                    
                    scanAndPushFiles('.');
                    self.postMessage({ type: 'done' });
                } catch (err) {
                    self.postMessage({ type: 'error', text: err.message });
                }
            };
        `;
        const blob = new Blob([workerCode], { type: 'application/javascript' });
        return URL.createObjectURL(blob);
    }

    decompressBtn.addEventListener('click', async () => {
        if (!targetFileObject || !directoryHandle) return;

        try {
            decompressBtn.disabled = true;
            dirPickerBtn.disabled = true;
            statusWrapper.style.display = 'block';
            
            setProgress(5, 'Preparing system threads...');
            const arrayBuffer = await targetFileObject.arrayBuffer();
            const vfsName = targetFileObject.name;

            const currentHref = window.location.href;
            const baseAbsoluteURL = currentHref.substring(0, currentHref.lastIndexOf('/') + 1);

            const workerURL = createWorkerBlobURL();
            const worker = new Worker(workerURL);

            let totalSavedFilesCount = 0;

            worker.postMessage({
                archiveBuffer: arrayBuffer,
                vfsName: vfsName,
                hostOrigin: baseAbsoluteURL
            }, [arrayBuffer]);

            worker.onmessage = async function(e) {
                const msg = e.data;
                if (msg.type === 'log') {
                    logToScreen(msg.text);
                } else if (msg.type === 'logErr') {
                    logToScreen(`[STDERR] ${msg.text}`, 'err');
                } else if (msg.type === 'status') {
                    setProgress(msg.pct, msg.text);
                } else if (msg.type === 'error') {
                    logToScreen(`[FATAL EXCEPTION] ${msg.text}`, 'err');
                    setProgress(100, 'Process Aborted', 'var(--error)');
                    worker.terminate();
                    URL.revokeObjectURL(workerURL);
                    decompressBtn.disabled = false;
                    dirPickerBtn.disabled = false;
                } else if (msg.type === 'file_chunk') {
                    try {
                        logToScreen(`[I/O Pipeline] Flushing asset node to host OS storage: /${msg.path}`);
                        const pathParts = msg.path.split('/');
                        let currentHandle = directoryHandle;
                        
                        for (let i = 0; i < pathParts.length - 1; i++) {
                            currentHandle = await currentHandle.getDirectoryHandle(pathParts[i], { create: true });
                        }
                        
                        const fileName = pathParts[pathParts.length - 1];
                        const fileHandle = await currentHandle.getFileHandle(fileName, { create: true });
                        const writeStream = await fileHandle.createWritable();
                        await writeStream.write(msg.data);
                        await writeStream.close();
                        totalSavedFilesCount++;
                    } catch (ioErr) {
                        logToScreen(`[I/O ERROR] Failed to write file ${msg.name}: ${ioErr.message}`, 'err');
                    }
                } else if (msg.type === 'done') {
                    if (totalSavedFilesCount > 0) {
                        setProgress(100, `Success! Extracted and committed ${totalSavedFilesCount} items natively.`, 'var(--success)');
                        logToScreen(`[SYSTEM] Infrastructure pipeline execution done. Synced ${totalSavedFilesCount} elements directly to target host storage.`, 'success');
                    } else {
                        setProgress(100, 'Done with empty result.', 'var(--error)');
                        logToScreen(`[WARNING] Core decoder process finished but target VFS report returned 0 payload items.`, 'err');
                    }
                    worker.terminate();
                    URL.revokeObjectURL(workerURL);
                    decompressBtn.disabled = false;
                    dirPickerBtn.disabled = false;
                }
            };

        } catch (err) {
            setProgress(100, 'Process Aborted', 'var(--error)');
            logToScreen(`[FATAL EXCEPTION] Pipeline broken: ${err.message}`, 'err');
            decompressBtn.disabled = false;
            dirPickerBtn.disabled = false;
        }
    });
