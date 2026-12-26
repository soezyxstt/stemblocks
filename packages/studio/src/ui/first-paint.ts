/**
 * Runs in the head, before anything is painted, so the page never flashes in the wrong theme. A reader who has chosen one
 * gets its pictures too, while the page still arrives.
 */
export const FIRST_PAINT = `(function(d){var c;try{c=localStorage.getItem("theme")}catch(e){}if(c!=="light"&&c!=="dark")c="";d.dataset.choice=c||"system";d.dataset.theme=c||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");if(c)new MutationObserver(function(_,o){if("ready"in d.dataset)return o.disconnect();document.querySelectorAll(".still source").forEach(function(s){s.media=c==="dark"?"all":"not all"})}).observe(d,{childList:true,subtree:true})})(document.documentElement)`;
