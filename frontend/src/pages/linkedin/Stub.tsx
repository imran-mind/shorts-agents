// E35 (issue #52): the LinkedIn workspace's pages until each story (E36) fills them in.
import type { FC } from "react";
import { TITLE, type PageId } from "../../app/router.ts";
import type { PageProps } from "../index.ts";

export function stub(page: PageId): FC<PageProps> {
  return function LinkedInStub() {
    return (
      <section className="page band" data-page={page}>
        <h1>{TITLE[page]}</h1>
        <p className="dempty">This part of the LinkedIn workspace is on its way.</p>
      </section>
    );
  };
}
