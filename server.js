const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const csv = require('csv-parser');
const XLSX = require('xlsx');

const app = express();
const PORT = process.env.PORT || 3000;

// IP Whitelist Configuration
// Adauga aici IP-urile pe care vrei sa le permiti
// Exemplu: '192.168.1.100', '203.0.113.45', etc.
const ALLOWED_IPS = [
  '127.0.0.1',           // localhost
  'localhost',
  '::1',                 // IPv6 localhost
  // Adauga mai jos IP-urile tale:
  // '192.168.X.X',
  // '203.0.113.X',
];

// Middleware: Verifica daca IP-ul e in whitelist
app.use((req, res, next) => {
  // Obtine IP-ul real (Railway e behind proxy)
  const clientIP = req.headers['x-forwarded-for']?.split(',')[0].trim() || 
                   req.ip || 
                   req.connection.remoteAddress;
  
  // Verifica daca IP-ul e in whitelist
  const isAllowed = ALLOWED_IPS.some(ip => 
    clientIP.includes(ip) || ip === clientIP
  );
  
  if (!isAllowed) {
    console.warn(`❌ Acces NEGAT pentru IP: ${clientIP}`);
    return res.status(403).send(`
      <h2>🔒 Acces Restricționat</h2>
      <p>IP-ul tău (${clientIP}) nu este autorizat.</p>
      <p>Contactează administratorul pentru a obține acces.</p>
    `);
  }
  
  console.log(`✅ Acces PERMIS pentru IP: ${clientIP}`);
  next();
});

// Configurare storage pentru upload-uri
const upload = multer({
  dest: 'uploads/',
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB max
});

// Folder pentru rezultate
const resultsDir = path.join(__dirname, 'results');
if (!fs.existsSync(resultsDir)) {
  fs.mkdirSync(resultsDir);
}

const resultsUploads = path.join(__dirname, 'uploads');
if (!fs.existsSync(resultsUploads)) {
  fs.mkdirSync(resultsUploads);
}

// Regex pentru RO + 9 cifre
const roRegex = /\bRO\d{9}\b/gi;

/**
 * Extrage coduri RO din text
 */
function extractROFromText(text) {
  const matches = text.match(roRegex) || [];
  return matches.map(m => m.toUpperCase());
}

/**
 * Procesează fișier CSV
 */
function processCSV(filePath) {
  return new Promise((resolve, reject) => {
    const ros = [];
    fs.createReadStream(filePath)
      .pipe(csv({ headers: false }))
      .on('data', (row) => {
        Object.values(row).forEach(cell => {
          if (cell) {
            ros.push(...extractROFromText(String(cell)));
          }
        });
      })
      .on('end', () => resolve(ros))
      .on('error', reject);
  });
}

/**
 * Procesează fișier TXT
 */
function processTXT(filePath) {
  try {
    const content = fs.readFileSync(filePath, { encoding: 'utf-8', flag: 'r' });
    return extractROFromText(content);
  } catch (e) {
    throw new Error(`Eroare la citirea TXT: ${e.message}`);
  }
}

/**
 * Procesează fișier XLSX/XLS
 */
function processXLSX(filePath) {
  try {
    const workbook = XLSX.readFile(filePath);
    const ros = [];
    
    workbook.SheetNames.forEach(sheetName => {
      const worksheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
      
      rows.forEach(row => {
        if (Array.isArray(row)) {
          row.forEach(cell => {
            if (cell) {
              ros.push(...extractROFromText(String(cell)));
            }
          });
        }
      });
    });
    
    return ros;
  } catch (e) {
    throw new Error(`Eroare la procesarea XLSX: ${e.message}`);
  }
}

/**
 * Procesează fișiere
 */
async function processFiles(files) {
  const allROs = [];
  const errors = [];
  
  for (const file of files) {
    try {
      const ext = path.extname(file.originalname).toLowerCase();
      let ros = [];
      
      if (ext === '.csv') {
        ros = await processCSV(file.path);
      } else if (ext === '.txt') {
        ros = processTXT(file.path);
      } else if (['.xlsx', '.xls'].includes(ext)) {
        ros = processXLSX(file.path);
      } else {
        errors.push(`Format ${ext} nu e suportat`);
        continue;
      }
      
      allROs.push(...ros);
    } catch (error) {
      errors.push(`${file.originalname}: ${error.message}`);
    } finally {
      // Șterge fișierul temporar
      fs.unlink(file.path, () => {});
    }
  }
  
  // Elimină duplicatele și sortează
  const uniqueROs = [...new Set(allROs)].sort();
  
  return { ros: uniqueROs, errors };
}

/**
 * Generează timestamp (ddmmyy_1)
 */
function generateTimestamp() {
  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = String(now.getFullYear()).slice(-2);
  return `${day}${month}${year}_1`;
}

/**
 * Frontend HTML
 */
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="ro">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Extractor RO Public</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }
        
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
        }
        
        .container {
            background: white;
            border-radius: 12px;
            box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
            max-width: 600px;
            width: 100%;
            padding: 40px;
        }
        
        h1 {
            font-size: 28px;
            margin-bottom: 10px;
            color: #333;
            text-align: center;
        }
        
        .subtitle {
            text-align: center;
            color: #666;
            margin-bottom: 30px;
            font-size: 14px;
        }
        
        .drop-zone {
            border: 2px dashed #667eea;
            border-radius: 8px;
            padding: 40px;
            text-align: center;
            cursor: pointer;
            transition: all 0.3s;
            background: #f8f9ff;
            margin-bottom: 20px;
        }
        
        .drop-zone:hover {
            border-color: #764ba2;
            background: #f0f1ff;
        }
        
        .drop-zone.dragover {
            border-color: #764ba2;
            background: #e8e9ff;
        }
        
        .drop-zone svg {
            width: 48px;
            height: 48px;
            margin-bottom: 16px;
            color: #667eea;
        }
        
        .drop-zone-text {
            font-size: 16px;
            font-weight: 500;
            color: #333;
            margin-bottom: 8px;
        }
        
        .drop-zone-subtext {
            font-size: 13px;
            color: #999;
            margin-bottom: 16px;
        }
        
        .btn {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            border: none;
            padding: 12px 24px;
            border-radius: 6px;
            cursor: pointer;
            font-weight: 600;
            transition: transform 0.2s;
            font-size: 14px;
        }
        
        .btn:hover {
            transform: translateY(-2px);
        }
        
        #fileInput {
            display: none;
        }
        
        .files-list {
            display: none;
            margin: 20px 0;
        }
        
        .file-item {
            background: #f8f9ff;
            border: 1px solid #e0e0ff;
            border-radius: 6px;
            padding: 12px;
            margin-bottom: 8px;
            display: flex;
            align-items: center;
            gap: 10px;
            font-size: 14px;
        }
        
        .file-icon {
            color: #667eea;
            font-weight: bold;
        }
        
        .processing {
            display: none;
            margin: 20px 0;
        }
        
        .progress-bar {
            width: 100%;
            height: 6px;
            background: #e0e0ff;
            border-radius: 3px;
            overflow: hidden;
        }
        
        .progress-fill {
            height: 100%;
            background: linear-gradient(90deg, #667eea 0%, #764ba2 100%);
            width: 0%;
            transition: width 0.3s;
        }
        
        .progress-text {
            font-size: 13px;
            color: #666;
            margin-bottom: 8px;
        }
        
        .results {
            display: none;
            margin: 20px 0;
        }
        
        .stats {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 12px;
            margin-bottom: 20px;
        }
        
        .stat {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 16px;
            border-radius: 8px;
            text-align: center;
        }
        
        .stat-value {
            font-size: 28px;
            font-weight: bold;
        }
        
        .stat-label {
            font-size: 12px;
            opacity: 0.9;
            margin-top: 4px;
        }
        
        .ro-list {
            background: #f8f9ff;
            border: 1px solid #e0e0ff;
            border-radius: 8px;
            padding: 16px;
            max-height: 300px;
            overflow-y: auto;
            font-family: 'Courier New', monospace;
            font-size: 13px;
            line-height: 1.6;
            margin-bottom: 16px;
        }
        
        .ro-item {
            color: #333;
        }
        
        .ro-item:nth-child(odd) {
            background: rgba(102, 126, 234, 0.05);
            padding: 4px 8px;
        }
        
        .btn-group {
            display: flex;
            gap: 12px;
        }
        
        .btn-download {
            flex: 1;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        }
        
        .btn-reset {
            flex: 1;
            background: #999;
        }
        
        .btn-reset:hover {
            background: #777;
        }
        
        .error {
            display: none;
            background: #fee;
            color: #c33;
            border: 1px solid #fcc;
            border-radius: 6px;
            padding: 12px;
            margin-bottom: 20px;
            font-size: 14px;
        }
        
        .success {
            display: none;
            background: #efe;
            color: #3c3;
            border: 1px solid #cfc;
            border-radius: 6px;
            padding: 12px;
            margin-bottom: 20px;
            font-size: 14px;
        }
    </style>
</head>
<body>
    <div class="container">
        <h1>🎯 Extractor RO</h1>
        <p class="subtitle">Extrage coduri RO (RO + 9 cifre) din orice fișier</p>
        
        <div class="error" id="error"></div>
        <div class="success" id="success"></div>
        
        <div class="drop-zone" id="dropZone">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 2v20M2 12h20"/>
            </svg>
            <div class="drop-zone-text">Trage fișierele aici</div>
            <div class="drop-zone-subtext">CSV, TXT, XLSX, XLS, DOCX, PPTX</div>
            <button class="btn" onclick="document.getElementById('fileInput').click()">
                Selectează fișiere
            </button>
        </div>
        
        <input type="file" id="fileInput" multiple accept=".csv,.txt,.xlsx,.xls,.docx,.pptx" />
        
        <div class="files-list" id="filesList">
            <h3 style="margin-bottom: 10px; color: #333;">Fișiere încărcate</h3>
            <div id="filesContent"></div>
        </div>
        
        <div class="processing" id="processing">
            <div class="progress-text">Procesare în curs...</div>
            <div class="progress-bar">
                <div class="progress-fill" id="progressFill"></div>
            </div>
        </div>
        
        <div class="results" id="results">
            <div class="stats">
                <div class="stat">
                    <div class="stat-value" id="totalCount">0</div>
                    <div class="stat-label">Coduri RO</div>
                </div>
                <div class="stat">
                    <div class="stat-value" id="filesCount">0</div>
                    <div class="stat-label">Fișiere</div>
                </div>
            </div>
            
            <div class="ro-list" id="roList"></div>
            
            <div class="btn-group">
                <button class="btn btn-download" onclick="downloadResults()">
                    ⬇️ Descarcă rezultate
                </button>
                <button class="btn btn-reset" onclick="resetAll()">
                    ↻ Reset
                </button>
            </div>
        </div>
    </div>
    
    <script>
        let uploadedFiles = [];
        let extractedROs = [];
        
        const dropZone = document.getElementById('dropZone');
        const fileInput = document.getElementById('fileInput');
        
        // Drag and drop
        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.classList.add('dragover');
        });
        
        dropZone.addEventListener('dragleave', () => {
            dropZone.classList.remove('dragover');
        });
        
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('dragover');
            handleFiles(e.dataTransfer.files);
        });
        
        fileInput.addEventListener('change', (e) => {
            handleFiles(e.target.files);
        });
        
        function handleFiles(files) {
            uploadedFiles = Array.from(files);
            displayFilesList();
            uploadAndProcess();
        }
        
        function displayFilesList() {
            const filesList = document.getElementById('filesList');
            const filesContent = document.getElementById('filesContent');
            
            filesContent.innerHTML = uploadedFiles.map(f => 
                \`<div class="file-item">
                    <span class="file-icon">📄</span>
                    <span>\${f.name}</span>
                </div>\`
            ).join('');
            
            filesList.style.display = 'block';
        }
        
        async function uploadAndProcess() {
            const formData = new FormData();
            uploadedFiles.forEach(file => {
                formData.append('files', file);
            });
            
            document.getElementById('processing').style.display = 'block';
            document.getElementById('results').style.display = 'none';
            document.getElementById('error').style.display = 'none';
            
            try {
                const response = await fetch('/api/extract', {
                    method: 'POST',
                    body: formData
                });
                
                const data = await response.json();
                
                if (!response.ok) {
                    throw new Error(data.error || 'Eroare la procesare');
                }
                
                extractedROs = data.ros;
                displayResults(data.errors);
            } catch (error) {
                document.getElementById('error').textContent = '❌ ' + error.message;
                document.getElementById('error').style.display = 'block';
            } finally {
                document.getElementById('processing').style.display = 'none';
            }
        }
        
        function displayResults(errors) {
            document.getElementById('totalCount').textContent = extractedROs.length;
            document.getElementById('filesCount').textContent = uploadedFiles.length;
            
            const roList = document.getElementById('roList');
            roList.innerHTML = extractedROs.map((ro, i) => 
                \`<div class="ro-item">\${i + 1}. \${ro}</div>\`
            ).join('');
            
            if (errors && errors.length > 0) {
                document.getElementById('error').textContent = 
                    '⚠️ ' + errors.join(' | ');
                document.getElementById('error').style.display = 'block';
            }
            
            document.getElementById('results').style.display = 'block';
        }
        
        function downloadResults() {
            if (extractedROs.length === 0) {
                alert('Nu sunt coduri de descărcat');
                return;
            }
            
            const now = new Date();
            const day = String(now.getDate()).padStart(2, '0');
            const month = String(now.getMonth() + 1).padStart(2, '0');
            const year = String(now.getFullYear()).slice(-2);
            const timestamp = \`\${day}\${month}\${year}_1\`;
            
            // CSV format with header and UTF-8 BOM
            const csvHeader = 'ID FERMIER';
            const csvRows = extractedROs.map(code => \`"\${code}"\`);
            const csvContent = [csvHeader, ...csvRows].join('\\n');
            
            // UTF-8 BOM for Excel compatibility
            const utf8BOM = '\\uFEFF';
            const content = utf8BOM + csvContent;
            
            const blob = new Blob([content], { type: 'text/csv; charset=utf-8' });
            const url = URL.createObjectURL(blob);
            
            const a = document.createElement('a');
            a.href = url;
            a.download = \`RO_extract_\${timestamp}.csv\`;
            a.click();
            
            URL.revokeObjectURL(url);
        }
        
        function resetAll() {
            uploadedFiles = [];
            extractedROs = [];
            document.getElementById('filesList').style.display = 'none';
            document.getElementById('results').style.display = 'none';
            document.getElementById('processing').style.display = 'none';
            document.getElementById('error').style.display = 'none';
            document.getElementById('filesContent').innerHTML = '';
            fileInput.value = '';
        }
    </script>
</body>
</html>
  `);
});

/**
 * API Upload și Procesare
 */
app.post('/api/extract', upload.array('files', 10), async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'Nu ai încărcat fișiere' });
  }
  
  try {
    const { ros, errors } = await processFiles(req.files);
    res.json({ ros, errors });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Stariu Server
 */
app.listen(PORT, () => {
  console.log(`
╔════════════════════════════════════════╗
║   🎯 Extractor RO - Server Activ      ║
╚════════════════════════════════════════╝

📍 Acces local: http://localhost:${PORT}
🌐 Acces public: https://your-domain.com

Fișiere acceptate:
  ✅ CSV, TXT
  ✅ XLSX, XLS
  ✅ DOCX, PPTX

Pornit la ${new Date().toLocaleString()}
  `);
});
