export const site = {
  name: "Bubl",
  domain: "app.debubl.com",
  url: "https://app.debubl.com",
  tagline: "Tu auto limpio. Tu tiempo, para vos.",
  description:
    "Agendá el lavado de tu auto desde el celular. Elegí Pickup, lavadero o servicio a domicilio según tu zona. Descargá Bubl para iOS y Android.",
  locale: "es",
};

const badges = {
  ios: { badge: "/badges/app-store.svg", alt: "Descargar en App Store" },
  android: { badge: "/badges/google-play.png", alt: "Disponible en Google Play" },
};

// Cada app tiene su ficha en las tiendas y su App Link (Android): desde el
// botón de Play se abre vía intent:// con `deepLink` y, si la app no está
// instalada, cae a la tienda. En iOS los Universal Links no se disparan desde
// el propio dominio (Safari los abre como página web), así que el botón va
// directo al App Store y el Smart App Banner (Base.astro) ofrece "Abrir" si
// está instalada.
export const apps = {
  // App de clientes: reclama todo el dominio salvo /runner/* y /pagopar/* (la
  // vuelta de Pagopar, que intercepta en su WebView).
  customer: {
    name: "Bubl",
    ios: {
      appId: "6807401310",
      url: "https://apps.apple.com/us/app/bubl/id6807401310",
      ...badges.ios,
    },
    android: {
      packageName: "com.mas595.bubl",
      url: "https://play.google.com/store/apps/details?id=com.mas595.bubl",
      ...badges.android,
    },
    deepLink: "https://app.debubl.com/open",
  },
  // App de proveedores (lavaderos): solo reclama rutas bajo /runner/*, ver
  // el intent-filter del AndroidManifest y apple-app-site-association.
  runner: {
    name: "Bubl para lavaderos",
    ios: {
      appId: "6804685476",
      url: "https://apps.apple.com/us/app/bubl-para-lavaderos/id6804685476",
      ...badges.ios,
    },
    android: {
      packageName: "com.mas595.bublrunner",
      url: "https://play.google.com/store/apps/details?id=com.mas595.bublrunner",
      ...badges.android,
    },
    deepLink: "https://app.debubl.com/runner/service-requests",
  },
};

export type AppKey = keyof typeof apps;

/**
 * La próxima versión de los Términos de los clientes, publicada antes de regir
 * (/terminos la anuncia arriba). La fecha tiene que quedar al menos 15 días
 * después del aviso: sección 16 de los Términos vigentes.
 */
export const nextTerms = {
  path: "/terminos/proxima-version/",
  effectiveDate: "[FECHA DE VIGENCIA]",
} as const;
