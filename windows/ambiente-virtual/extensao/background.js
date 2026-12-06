let queue=Promise.resolve();
function schedule(){queue=queue.catch(()=>{}).then(async()=>{const {enabled}=await chrome.storage.local.get("enabled");if(!enabled)return;const tabs=await chrome.tabs.query({});const urls=tabs.flatMap(t=>{try{const u=new URL(t.url);if(!["http:","https:"].includes(u.protocol)||u.username||u.password)return [];u.search="";u.hash="";return [u.href];}catch{return [];}}).slice(0,50);if(urls.length&&(await chrome.storage.local.get("enabled")).enabled)await chrome.storage.local.set({snapshot:{urls,updatedAt:Date.now()}});});}
for(const event of [chrome.tabs.onUpdated,chrome.tabs.onCreated,chrome.tabs.onRemoved,chrome.tabs.onMoved])event.addListener(schedule);
chrome.alarms.onAlarm.addListener(a=>{if(a.name==="capture")schedule();});
function init(){chrome.alarms.create("capture",{periodInMinutes:1});schedule();}
chrome.runtime.onInstalled.addListener(init);chrome.runtime.onStartup.addListener(init);
chrome.storage.onChanged.addListener((c,a)=>{if(a==="local"&&c.enabled){if(c.enabled.newValue)schedule();else queue=queue.catch(()=>{}).then(()=>chrome.storage.local.remove("snapshot"));}});
