const express = require('express');
const github = require('../utils/github');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { readAll, writeAll, generateId } = require('../utils/db');
const upload = require('../middleware/upload');
const authMiddleware = require('../middleware/auth');

const MAX_IMAGES = 10;
const MAX_VIDEOS = 2;
const { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } = upload;

// Admin panel "images" (rasmlar), "videos" (videolar) va "youtube" (havola) maydonlarini yuboradi.
// Eski versiyalar bilan moslik uchun yakka "image" maydoni ham qabul qilinadi.
const uploadFields = upload.fields([
  { name: 'images', maxCount: MAX_IMAGES },
  { name: 'image', maxCount: 1 },
  { name: 'videos', maxCount: MAX_VIDEOS },
]);

// multer xatolarini (hajm, tur, soni) tushunarli JSON ko'rinishida qaytaramiz
function handleUpload(req, res, next) {
  uploadFields(req, res, (err) => {
    if (!err) {
      // Multer umumiy chegarani videoga qarab qo'yadi; rasmlar uchun 5MB ni alohida tekshiramiz
      const oversizedImage = getUploadedImages(req).find((f) => f.size > MAX_IMAGE_BYTES);
      if (oversizedImage) {
        removeAllUploaded(req);
        return res.status(400).json({ error: 'Har bir rasm hajmi 5MB dan oshmasligi kerak' });
      }
      return next();
    }

    let message = 'Fayl yuklashda xatolik yuz berdi';
    if (err.code === 'LIMIT_FILE_SIZE') {
      message = 'Fayl hajmi juda katta (rasm 5MB, video 25MB gacha)';
    } else if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') {
      message = `Bir yangilikka ko'pi bilan ${MAX_IMAGES} ta rasm va ${MAX_VIDEOS} ta video yuklash mumkin`;
    } else if (err.message) {
      message = err.message;
    }
    return res.status(400).json({ error: message });
  });
}

// Shu so'rovda yuklangan hamma faylni ham diskdan, ham GitHub'dan o'chiradi
function removeAllUploaded(req) {
  getUploadedFiles(req).forEach((file) => removePublicFile(toPublicPath(file)));
}

// "/uploads/xxx.jpg" ko'rinishidagi yo'lni diskdagi haqiqiy faylga aylantiradi
function removePublicFile(publicPath) {
  if (!publicPath || typeof publicPath !== 'string') return;
  if (!publicPath.startsWith('/uploads/')) return;

  const uploadsDir = path.join(__dirname, '..', 'uploads');
  const filePath = path.join(__dirname, '..', publicPath);

  // Faqat uploads papkasi ichidagi fayllargina o'chiriladi (path traversal himoyasi)
  if (!filePath.startsWith(uploadsDir + path.sep)) return;

  github.deleteFile(publicPath.replace(/^\//, ''), "upload: eski fayl o'chirildi").catch((err) =>
    console.error("GitHub'dan faylni o'chirishda xatolik:", err.message)
  );

  if (fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch (err) {
      console.error("Eski faylni o'chirishda xatolik:", err.message);
    }
  }
}

function getUploadedImages(req) {
  const files = [];
  if (req.files) {
    if (Array.isArray(req.files.images)) files.push(...req.files.images);
    if (Array.isArray(req.files.image)) files.push(...req.files.image);
  }
  return files;
}

function getUploadedVideos(req) {
  return req.files && Array.isArray(req.files.videos) ? req.files.videos.slice() : [];
}

function getUploadedFiles(req) {
  return getUploadedImages(req).concat(getUploadedVideos(req));
}

function toPublicPath(file) {
  return `/uploads/${file.filename}`;
}

// Eski yangiliklarda faqat "image" bo'ladi, yangilarida "gallery" massivi
function galleryOf(item) {
  if (item && Array.isArray(item.gallery) && item.gallery.length) return item.gallery.slice();
  if (item && item.image) return [item.image];
  return [];
}

// YouTube havolasidan video ID ni ajratib olamiz (youtu.be, watch?v=, shorts, embed)
function parseYoutubeId(raw) {
  if (raw === undefined || raw === null) return undefined; // maydon yuborilmagan
  const value = String(raw).trim();
  if (!value) return null; // bo'sh - havola o'chirildi
  const match = value.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return match ? match[1] : 'INVALID';
}

// PUT so'rovida qaysi eski fayllar qoldirilishini "keep..." maydonlari bildiradi
function parseKeepList(raw) {
  if (raw === undefined || raw === null) return null; // maydon yuborilmagan - hammasini qoldiramiz
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    const value = raw.trim();
    if (!value) return [];
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : null;
    } catch (err) {
      return null;
    }
  }
  return null;
}

// Eski yangiliklarda "videos" maydoni bo'lmasligi mumkin
function normalizeVideos(item) {
  return Array.isArray(item.videos) ? item.videos : [];
}

// GET /api/news - barcha yangiliklarni olish (eng yangisi birinchi)
router.get('/', (req, res) => {
  const news = readAll().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json({ news });
});

// GET /api/news/:id - bitta yangilikni olish
router.get('/:id', (req, res) => {
  const news = readAll();
  const item = news.find((n) => n.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Yangilik topilmadi' });
  res.json({ news: item });
});

// POST /api/news - yangi yangilik (rasmlar, videolar va/yoki YouTube havolasi bilan) - faqat admin
router.post('/', authMiddleware, handleUpload, (req, res) => {
  const { title, text } = req.body;
  const images = getUploadedImages(req);
  const videos = getUploadedVideos(req);

  if (!title || !text) {
    removeAllUploaded(req);
    return res.status(400).json({ error: 'Sarlavha va matn kiritilishi shart' });
  }

  const youtube = parseYoutubeId(req.body.youtube);
  if (youtube === 'INVALID') {
    removeAllUploaded(req);
    return res.status(400).json({ error: "YouTube havolasi noto'g'ri. Masalan: https://youtu.be/XXXXXXXXXXX" });
  }

  const gallery = images.map(toPublicPath);
  const news = readAll();
  const newItem = {
    id: generateId(),
    title,
    text,
    image: gallery[0] || null, // eski sahifalar bilan moslik uchun birinchi rasm
    gallery, // barcha rasmlar
    videos: videos.map(toPublicPath), // yuklangan video fayllar
    youtube: youtube || null, // YouTube video ID (yoki null)
    createdAt: new Date().toISOString(),
  };

  news.push(newItem);
  writeAll(news)
    .then(() => res.status(201).json({ success: true, news: newItem }))
    .catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Saqlashda xatolik yuz berdi' });
    });
});

// PUT /api/news/:id - yangilikni tahrirlash - faqat admin
router.put('/:id', authMiddleware, handleUpload, (req, res) => {
  const news = readAll();
  const index = news.findIndex((n) => n.id === req.params.id);

  if (index === -1) {
    removeAllUploaded(req);
    return res.status(404).json({ error: 'Yangilik topilmadi' });
  }

  const { title, text } = req.body;
  const youtube = parseYoutubeId(req.body.youtube);
  if (youtube === 'INVALID') {
    removeAllUploaded(req);
    return res.status(400).json({ error: "YouTube havolasi noto'g'ri. Masalan: https://youtu.be/XXXXXXXXXXX" });
  }

  const old = news[index];

  // Rasmlar: qaysi eskisi qolishi, qaysilari o'chishi
  const oldGallery = galleryOf(old);
  const keepImages = parseKeepList(req.body.keepImages);
  const remainedImages = keepImages ? oldGallery.filter((img) => keepImages.includes(img)) : oldGallery;
  oldGallery.filter((img) => !remainedImages.includes(img)).forEach(removePublicFile);

  const addedImages = getUploadedImages(req);
  const imageRoom = Math.max(0, MAX_IMAGES - remainedImages.length);
  const acceptedImages = addedImages.slice(0, imageRoom);
  addedImages.slice(imageRoom).forEach((f) => removePublicFile(toPublicPath(f)));
  const gallery = remainedImages.concat(acceptedImages.map(toPublicPath));

  // Videolar: xuddi shunday
  const oldVideos = normalizeVideos(old);
  const keepVideos = parseKeepList(req.body.keepVideos);
  const remainedVideos = keepVideos ? oldVideos.filter((v) => keepVideos.includes(v)) : oldVideos;
  oldVideos.filter((v) => !remainedVideos.includes(v)).forEach(removePublicFile);

  const addedVideos = getUploadedVideos(req);
  const videoRoom = Math.max(0, MAX_VIDEOS - remainedVideos.length);
  const acceptedVideos = addedVideos.slice(0, videoRoom);
  addedVideos.slice(videoRoom).forEach((f) => removePublicFile(toPublicPath(f)));
  const videos = remainedVideos.concat(acceptedVideos.map(toPublicPath));

  news[index] = {
    ...old,
    title: title ?? old.title,
    text: text ?? old.text,
    image: gallery[0] || null,
    gallery,
    videos,
    youtube: youtube === undefined ? (old.youtube ?? null) : youtube,
    updatedAt: new Date().toISOString(),
  };

  writeAll(news)
    .then(() => res.json({ success: true, news: news[index] }))
    .catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Yangilashda xatolik yuz berdi' });
    });
});

// DELETE /api/news/:id - yangilikni o'chirish - faqat admin
router.delete('/:id', authMiddleware, (req, res) => {
  const news = readAll();
  const index = news.findIndex((n) => n.id === req.params.id);

  if (index === -1) return res.status(404).json({ error: 'Yangilik topilmadi' });

  galleryOf(news[index]).forEach(removePublicFile);
  normalizeVideos(news[index]).forEach(removePublicFile);

  news.splice(index, 1);
  writeAll(news)
    .then(() => res.json({ success: true }))
    .catch((err) => {
      console.error(err);
      res.status(500).json({ error: "O'chirishda xatolik yuz berdi" });
    });
});

module.exports = router;
