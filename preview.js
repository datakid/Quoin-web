const NativeWorker = window.Worker;
window.Worker = function (url, options) {
  const source = URL.createObjectURL(new Blob([`import ${JSON.stringify(String(url))};`], { type: 'text/javascript' }));
  return new NativeWorker(source, { ...options, type: 'module' });
};
const until = (find) => new Promise((resolve) => {
  const timer = setInterval(() => {
    const found = find();
    if (!found) return;
    clearInterval(timer);
    resolve(found);
  }, 100);
});
async function demo(mode) {
  (await until(() => document.querySelectorAll('.start-action')[1])).click();
  const item = await until(() => [...document.querySelectorAll('.tree-item')].find((el) => el.textContent.includes('FinalTable')));
  item.click();
  await until(() => document.querySelector('.item-title')?.textContent.includes('FinalTable'));
  document.querySelector('.run-main').click();
  await until(() => document.querySelector('.grid-cell'));
  if (mode !== 'collapsed') return;
  document.documentElement.dataset.theme = 'dark';
  document.querySelector('.nav-collapse').click();
  document.querySelector('.inspector-toggle').click();
  document.querySelector('.dock-toggle').click();
  document.documentElement.dataset.ready = 'true';
}
if (document.documentElement.dataset.demo) demo(document.documentElement.dataset.demo);
