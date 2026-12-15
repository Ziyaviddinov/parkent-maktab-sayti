const multer = require('multer');
const path = require('path');
const fs = require('fs');
const github = require('../utils/github');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Rasm diskka yoziladi va GitHub'dagi uploads/ papkasiga commit qilinadi.
// Shunda server qayta ishga tushganda ham rasm yo'qolmaydi.
const githubStorage = {
  _handleFile(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const filename = Date.now() + '-' + Math.round(Math.random() * 1e9) + ext;
    const fullPath = path.join(UPLOAD_DIR, filename);
    const chunks = [];

    file.stream.on('data', (chunk) => chunks.push(chunk));
    file.stream.on('error', cb);
    file.stream.on('end', async () => {
      try {
        const buffer = Buffer.concat(chunks);
        await fs.promises.writeFile(fullPath, buffer);
        await github.putFile(`uploads/${filename}`, buffer, `upload: ${filename}`);
        cb(null, { filename, path: fullPath, size: buffer.length });
      } catch (err) {
        fs.promises.unlink(fullPath).catch(() => {});
        cb(err);
      }
    });
  },
  _removeFile(req, file, cb) {
    fs.unlink(file.path, cb);
  },
};

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

// Hajm chegaralari (bayt). Videolar GitHub'ga commit qilinadi, shuning uchun ular kichikroq.
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

const storage = githubStorage;

// Maydon nomiga qarab tur tekshiriladi: "videos" - video, qolganlari - rasm
function fileFilter(req, file, cb) {
  if (file.fieldname === 'videos') {
    // Ba'zi tizimlar videoga "application/octet-stream" yuboradi - kengaytmasiga qarab ham tekshiramiz
    const ext = path.extname(file.originalname).toLowerCase();
    const byExt = ['.mp4', '.webm', '.mov'].includes(ext) && file.mimetype === 'application/octet-stream';
    if (ALLOWED_VIDEO_TYPES.includes(file.mimetype) || byExt) return cb(null, true);
    return cb(new Error('Faqat video fayllar (MP4, WEBM, MOV) qabul qilinadi'), false);
  }
  if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) return cb(null, true);
  return cb(new Error('Faqat rasm fayllari (jpg, png, webp, gif) qabul qilinadi'), false);
}

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_VIDEO_BYTES, // eng katta ruxsat etilgan hajm; rasm uchun alohida tekshiriladi
    files: 14, // 10 ta rasm + 2 ta video + zaxira
  },
});

module.exports = upload;
module.exports.MAX_IMAGE_BYTES = MAX_IMAGE_BYTES;
module.exports.MAX_VIDEO_BYTES = MAX_VIDEO_BYTES;
