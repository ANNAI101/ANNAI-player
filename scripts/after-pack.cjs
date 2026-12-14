const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * electron-builder 自带的 rcedit 2.6 无法给 Electron 33 的 180MB 主程序写入资源，
 * 而且 rcedit 在含中文的路径下会报 "Unable to commit changes"。
 * 所以这里关掉内置编辑（win.signAndEditExecutable=false），
 * 在 afterPack 里把 exe 复制到 ASCII 临时目录改好图标和版本信息，再放回去。
 */
module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const { rcedit } = await import('rcedit');
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const version = context.packager.appInfo.version;
  const temp = path.join(os.tmpdir(), `annai-resource-edit-${process.pid}.exe`);

  fs.copyFileSync(exe, temp);
  try {
    await rcedit(temp, {
      'version-string': {
        CompanyName: 'ANNAI音乐',
        FileDescription: 'ANNAI音乐 · 在线歌词播放器',
        ProductName: 'ANNAI音乐',
        InternalName: 'ANNAI音乐',
        OriginalFilename: `${context.packager.appInfo.productFilename}.exe`,
        LegalCopyright: 'Copyright © 2026 ANNAI音乐',
      },
      'file-version': version,
      'product-version': `${version}.0`,
      icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    });
  } finally {
    fs.copyFileSync(temp, exe);
    fs.rmSync(temp, { force: true });
  }
};
