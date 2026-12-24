/// <reference types="vite/client" />
declare module "virtual:blocks" {
  const list: { id: string; title: string; topics: string[] }[];
  export default list;
}
