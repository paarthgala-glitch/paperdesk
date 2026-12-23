import { hrefFor } from "./router";
import { Icon } from "./icons";

export function NotFound() {
  return (
    <main className="wrap page">
      <div className="empty big">
        <b>That page doesn’t exist</b>
        The link may be old or mistyped.
        <p><a className="btn primary" href={hrefFor.library()}><Icon name="library" />Go to your library</a></p>
      </div>
    </main>
  );
}
