import { describe, expect, it } from "vitest";
import { breadcrumbListJsonLd } from "./structured-data";

describe("breadcrumbListJsonLd", () => {
  it("omits intermediate crumbs without href so every ListItem carries item", () => {
    const schema = breadcrumbListJsonLd(
      [{ label: "Alternatives" }, { label: "Akiflow" }],
      "/alternative/akiflow",
    );

    expect(schema.itemListElement).toEqual([
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: "https://opensunsama.com/",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Akiflow",
        item: "https://opensunsama.com/alternative/akiflow",
      },
    ]);
  });

  it("keeps linked intermediate crumbs with sequential positions", () => {
    const schema = breadcrumbListJsonLd(
      [{ label: "Features", href: "/#features" }, { label: "Time blocking" }],
      "/features/time-blocking",
    );

    expect(schema.itemListElement).toEqual([
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: "https://opensunsama.com/",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Features",
        item: "https://opensunsama.com/#features",
      },
      {
        "@type": "ListItem",
        position: 3,
        name: "Time blocking",
        item: "https://opensunsama.com/features/time-blocking",
      },
    ]);
  });
});
