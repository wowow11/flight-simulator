// 獨立網站版設定：3D 程式庫使用本資料夾內的檔案，不需連到其他網站
window.SIM={three:'three.min.js'};
if('serviceWorker' in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('sw.js').catch(()=>{});
