// Resizes to max 1200px on longest side, JPEG 82% quality.
// Reduces a typical 4–8 MB phone photo to ~150–350 KB.
export function resizeImageForUpload(file, maxPx = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxPx || height > maxPx) {
        const ratio = Math.min(maxPx / width, maxPx / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Image could not be converted.'))), 'image/jpeg', quality);
    };
    // e.g. HEIC outside Safari: without this the caller waits forever.
    img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('Image could not be read.')); };
    img.src = objectUrl;
  });
}
