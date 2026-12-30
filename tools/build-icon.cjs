'use strict';
// Render the vector app logo into an ICO with PNG entries for Windows.
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('./test-runtime.cjs')('sharp');
(async () => {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = await Promise.all(sizes.map(size =>
    sharp(path.join(__dirname,'..','logo.svg'), {density: 540})
      .resize(size,size).png().toBuffer()
  ));
  const header = Buffer.alloc(6+16*sizes.length);
  header.writeUInt16LE(1,2);
  header.writeUInt16LE(images.length,4);
  let offset = header.length;
  images.forEach((data,i) => {
    const n = 6+16*i;
    header[n] = header[n+1] = sizes[i] % 256;
    header.writeUInt16LE(1,n+4);
    header.writeUInt16LE(32,n+6);
    header.writeUInt32LE(data.length,n+8);
    header.writeUInt32LE(offset,n+12);
    offset += data.length;
  });
  fs.writeFileSync(path.join(__dirname,'logo.ico'),Buffer.concat([header,...images]));
})();
