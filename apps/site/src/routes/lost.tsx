import { Link } from "react-router";

export const meta = () => [{ title: "No page here | StemBlocks" }, { name: "robots", content: "noindex" }];
export default function Lost() {
  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page-head">
        <h1>There is no page at this address</h1>
        <p>It may have moved. These are the places most people look for.</p>
      </div>
      <ul className="ways">
        <li><Link to="/docs">Docs</Link></li>
        <li><Link to="/blocks">All blocks</Link></li>
        <li><Link to="/elements">All elements</Link></li>
        <li><Link to="/">Home</Link></li>
      </ul>
    </main>
  );
}
