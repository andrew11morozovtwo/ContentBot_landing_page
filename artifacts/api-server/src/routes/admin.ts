import { Router, type IRouter } from "express";
import multer from "multer";
import { replaceKnowledgeBase, isKBLoaded, getKBPath } from "../lib/knowledge-base.js";
import fs from "node:fs";

const router: IRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const ADMIN_HTML = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>ContentBot Admin</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f5f7fa;color:#1a1a2e;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
    .card{background:#fff;border-radius:16px;box-shadow:0 4px 24px rgba(0,0,0,.08);padding:40px;max-width:480px;width:100%}
    h1{font-size:22px;font-weight:700;margin-bottom:6px;color:#0088cc}
    .sub{color:#666;font-size:14px;margin-bottom:32px}
    label{display:block;font-size:13px;font-weight:600;margin-bottom:8px;color:#444}
    .dropzone{border:2px dashed #d0d8e0;border-radius:12px;padding:40px 20px;text-align:center;cursor:pointer;transition:border-color .2s,background .2s;position:relative}
    .dropzone:hover,.dropzone.drag{border-color:#0088cc;background:#f0f8ff}
    .dropzone input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%}
    .dropzone svg{width:40px;height:40px;stroke:#aab;margin-bottom:12px}
    .dropzone p{font-size:14px;color:#888}
    .dropzone .fname{font-size:13px;color:#0088cc;margin-top:8px;font-weight:600}
    button{margin-top:20px;width:100%;padding:14px;background:#0088cc;color:#fff;border:none;border-radius:10px;font-size:15px;font-weight:600;cursor:pointer;transition:background .2s}
    button:hover{background:#006faa}
    button:disabled{background:#aac8db;cursor:not-allowed}
    .status{margin-top:16px;padding:12px 16px;border-radius:8px;font-size:13px;display:none}
    .status.ok{background:#e6f7ee;color:#1a7a4a;display:block}
    .status.err{background:#fdf0f0;color:#c0392b;display:block}
    .info{margin-top:24px;padding:14px;background:#f0f8ff;border-radius:8px;font-size:13px;color:#555}
    .info strong{color:#0088cc}
  </style>
</head>
<body>
<div class="card">
  <h1>📂 ContentBot Admin</h1>
  <p class="sub">Загрузка базы знаний для AI-консультанта</p>

  <form id="uploadForm" enctype="multipart/form-data">
    <label>Файл базы знаний (.txt)</label>
    <div class="dropzone" id="dropzone">
      <input type="file" name="kb" accept=".txt" id="fileInput" required/>
      <svg viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M12 12V4M8 8l4-4 4 4"/>
      </svg>
      <p>Перетащите файл или нажмите для выбора</p>
      <div class="fname" id="fname"></div>
    </div>
    <button type="submit" id="submitBtn">Загрузить и пересобрать базу</button>
  </form>

  <div class="status" id="status"></div>

  <div class="info" id="info">Загрузка...</div>
</div>

<script>
const fileInput = document.getElementById('fileInput');
const fname = document.getElementById('fname');
const status = document.getElementById('status');
const submitBtn = document.getElementById('submitBtn');
const dropzone = document.getElementById('dropzone');
const info = document.getElementById('info');

fileInput.addEventListener('change', () => {
  fname.textContent = fileInput.files[0]?.name || '';
});
dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('drag'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
dropzone.addEventListener('drop', e => { e.preventDefault(); dropzone.classList.remove('drag'); fileInput.files = e.dataTransfer.files; fname.textContent = fileInput.files[0]?.name || ''; });

document.getElementById('uploadForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!fileInput.files[0]) return;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Загрузка...';
  status.className = 'status';
  const fd = new FormData();
  fd.append('kb', fileInput.files[0]);
  try {
    const r = await fetch('/api/admin/upload', { method: 'POST', body: fd });
    const d = await r.json();
    if (r.ok) {
      status.className = 'status ok';
      status.textContent = '✅ ' + d.message;
      loadInfo();
    } else {
      status.className = 'status err';
      status.textContent = '❌ ' + (d.error || 'Ошибка загрузки');
    }
  } catch(err) {
    status.className = 'status err';
    status.textContent = '❌ Сетевая ошибка: ' + err.message;
  }
  submitBtn.disabled = false;
  submitBtn.textContent = 'Загрузить и пересобрать базу';
});

async function loadInfo() {
  try {
    const r = await fetch('/api/admin/status');
    const d = await r.json();
    info.innerHTML = d.loaded
      ? '<strong>✅ База знаний загружена:</strong> ' + d.chunks + ' фрагментов, файл: ' + d.file
      : '<strong>⚠️ База знаний не загружена.</strong> Загрузите .txt файл выше.';
  } catch { info.textContent = ''; }
}
loadInfo();
</script>
</body>
</html>`;

// GET /api/admin
router.get("/", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(ADMIN_HTML);
});

// GET /api/admin/status
router.get("/status", (_req, res) => {
  const loaded = isKBLoaded();
  const file = getKBPath();
  let chunks = 0;
  try {
    if (loaded && fs.existsSync(file)) {
      const text = fs.readFileSync(file, "utf-8");
      chunks = text.split(/\n{2,}/).filter(Boolean).length;
    }
  } catch { /* ignore */ }
  res.json({ loaded, chunks, file: loaded ? file.split("/").pop() : null });
});

// POST /api/admin/upload
router.post("/upload", upload.single("kb"), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded. Send a .txt file as 'kb' field." });
    return;
  }
  if (!req.file.originalname.endsWith(".txt")) {
    res.status(400).json({ error: "Only .txt files are accepted." });
    return;
  }
  try {
    const content = req.file.buffer.toString("utf-8");
    if (content.trim().length < 100) {
      res.status(400).json({ error: "File is too short or empty." });
      return;
    }
    replaceKnowledgeBase(content);
    res.json({ message: `База знаний успешно обновлена. Файл: ${req.file.originalname}`, size: content.length });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

export default router;
