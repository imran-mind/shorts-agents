// A page not ported to React yet (E11 S11.4–S11.7): the old dashboard on the backend still has it.
import { TITLE, type PageId } from "../app/router.ts";

export function Placeholder({ page }: { page: PageId }) {
  return (
    <section className="page band" data-page={page}>
      <div className="phead">
        <div>
          <h1>{TITLE[page]}</h1>
          <p>This page moves to the new dashboard in epic E11. Until then it's on the old dashboard (the backend's port).</p>
        </div>
      </div>
    </section>
  );
}
