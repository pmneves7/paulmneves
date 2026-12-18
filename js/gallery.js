// Newest first by photo date. Entries without a known date go last.
const GALLERY_ITEMS = [
  {
    src: "media/gallery/chalkboard-lattice.jpg",
    date: "2026-12-07",
    alt: "Chalkboard lattice diagram drawn as six connected triangles",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/mosaic.jpeg",
    date: "2026-05-19",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/beamline.jpeg",
    date: "2026-04-08",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/crystals.jpeg",
    date: "2026-03-14",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/powder-swirl.jpg",
    date: "2026-01-14",
    alt: "Orange, black, and white powders in a shallow dish",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/license_plate.jpeg",
    date: "2025-11-28",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/ripples.jpeg",
    date: "2025-09-29",
    alt: "Sunlight patterns on rippling water",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/illuminated-glass-sphere.jpg",
    date: "2025-05-27",
    alt: "Illuminated lattice etched inside a glass sphere",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/IMG_3310.jpeg",
    date: "2025-05-17",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/MIT.jpeg",
    date: "2025-04-20",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/beamline2.jpeg",
    date: "2025-03-10",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/recursive.jpeg",
    date: "2025-02-26",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/dinner.jpeg",
    date: "2024-12-04",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/scattering-pattern.jpg",
    date: "2024-10-10",
    alt: "Scattering intensity map with six bright spots around the center",
    title: "",
    caption: "",
    fit: "contain",
  },
  {
    src: "media/gallery/beamline4.jpg",
    date: "2024-07-08",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/strain.jpg",
    date: "2024-07-07",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/spectrum-map.jpg",
    date: "2024-06-29",
    alt: "Red intensity map with a bright central ring and a color scale",
    title: "",
    caption: "",
    fit: "contain",
  },
  {
    src: "media/gallery/beamline3.jpg",
    date: "2024-03-25", // Approximate.
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/mosaic2.jpg",
    date: "2024-03-05",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/dilution_fridge.jpg",
    date: "2023-12-19",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/josh_switzerland.jpg",
    date: "2023-11-05",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/beamline5.jpg",
    date: "2023-10-08",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/dilution2.jpg",
    date: "2023-09-14",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/outdoor-crystal-model.jpg",
    date: "2023-08-31",
    alt: "Crystal structure model overlaid on an outdoor courtyard",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/SNS.jpg",
    date: "2023-08-11",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/wheeler.jpg",
    date: "2023-07-15",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/field-sweep.jpg",
    date: "2023-03-30",
    alt: "Field sweep plot with oscillations and a sharp dip at zero",
    title: "",
    caption: "",
    fit: "contain",
  },
  {
    src: "media/gallery/arpes.jpg",
    date: "2022-12-02",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/maglab.jpg",
    date: "2022-11-09",
    alt: "Racks of instruments and cabling connected to a laboratory experiment",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/rotator.jpg",
    date: "2022-11-07",
    alt: "",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/45-tesla-magnet.jpg",
    date: "2021-11-03",
    alt: "Person standing in front of a 45-tesla magnet",
    title: "",
    caption: "",
    fit: "contain",
  },
  {
    src: "media/gallery/glowing-sample.jpg",
    date: "2021-05-18",
    alt: "Glowing sample surrounded by four bright tips inside a chamber",
    title: "",
    caption: "",
  },
  {
    src: "media/gallery/green-powder.jpg",
    date: "2017-03-08",
    alt: "Green powder in a translucent faceted mortar",
    title: "",
    caption: "",
  },
];

function renderGallery() {
  const grid = document.getElementById("gallery-grid");
  const empty = document.getElementById("gallery-empty");
  if (!grid || !empty) return;

  if (GALLERY_ITEMS.length === 0) {
    empty.hidden = false;
    grid.hidden = true;
    return;
  }

  empty.hidden = true;
  grid.hidden = false;
  grid.replaceChildren();

  const dialog = document.getElementById("gallery-lightbox");
  const dialogImg = document.getElementById("gallery-lightbox-img");
  const dialogCaption = document.getElementById("gallery-lightbox-caption");

  if (dialog && !dialog.dataset.bound) {
    dialog.dataset.bound = "true";
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  for (const item of GALLERY_ITEMS) {
    const figure = document.createElement("figure");
    figure.className = "gallery-item";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "gallery-thumb";
    button.setAttribute("aria-label", item.alt || "View image");
    if (item.title) {
      button.title = item.title;
    }

    const img = document.createElement("img");
    img.src = item.src;
    img.alt = item.alt || "";
    img.loading = "lazy";
    if (item.fit === "contain") {
      img.style.objectFit = "contain";
    }
    if (item.title) {
      img.title = item.title;
    }

    button.appendChild(img);
    button.addEventListener("click", () => {
      if (!dialog || !dialogImg) return;
      dialogImg.src = item.src;
      dialogImg.alt = item.alt || "";
      if (item.title) {
        dialogImg.title = item.title;
      } else {
        dialogImg.removeAttribute("title");
      }
      if (dialogCaption) {
        dialogCaption.textContent = item.caption || "";
        dialogCaption.hidden = !item.caption;
      }
      dialog.showModal();
    });

    figure.appendChild(button);

    if (item.caption) {
      const figcaption = document.createElement("figcaption");
      figcaption.textContent = item.caption;
      figure.appendChild(figcaption);
    }

    grid.appendChild(figure);
  }
}

renderGallery();
