const crypto = require("node:crypto");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const ADDRESS_FIELDS = ["street", "line1", "line2", "city", "state", "postalCode", "country", "landmark"];
const object = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const clone = (value) => JSON.parse(JSON.stringify(value));
const cloneSettings = (value) => clone(object(value));
const cloneMedia = (settings) => {
  const media = clone(object(object(settings).media));
  for (const key of ["gallery", "facilities", "trainers"]) media[key] = Array.isArray(media[key]) ? media[key] : [];
  return media;
};
const safeAddress = (value) => Object.fromEntries(ADDRESS_FIELDS.filter((key) => typeof object(value)[key] === "string").map((key) => [key, object(value)[key]]));
const normalizeHours = (value) => Object.fromEntries(DAYS.map((day) => {
  const source = object(object(value)[day]);
  const open = typeof source.open === "string" ? source.open : typeof source.opening === "string" ? source.opening : "";
  const close = typeof source.close === "string" ? source.close : typeof source.closing === "string" ? source.closing : "";
  const validTime = (time) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : "";
  return [day, { open: validTime(open), close: validTime(close), closed: source.closed === true }];
}));
const normalizeContent = (items, prefix, nameKey = "name") => (Array.isArray(items) ? items : []).map((item, index) => typeof item === "string"
  ? { id: `${prefix}-${index + 1}`, [nameKey]: item, description: "", specialization: "", experience: "", biography: "", contact: "", showContact: false, imageId: null, displayOrder: index, isActive: true }
  : { ...item, id: item.id || `${prefix}-${index + 1}`, displayOrder: item.displayOrder ?? index, isActive: item.isActive !== false });

const createWebsiteDraft = (gym) => {
  const published = cloneSettings(gym.websiteSettings);
  const media = cloneMedia(published);
  const hours = normalizeHours(published.businessHours);
  const legacyLogo = gym.logo ? { id: "published-logo", key: gym.logo, alt: "Gym logo", uploadedAt: null } : null;
  if (!media.logo && legacyLogo) media.logo = legacyLogo;
  return {
    profile: {
      gymName: gym.gymName || "", email: gym.email || "", phone: gym.phone || "", whatsappNumber: published.whatsappNumber || "",
      address: { country: "India", ...safeAddress(gym.address) }, establishedYear: published.establishedYear || null, category: published.category || "",
      mapLink: published.mapLink || "", openingHours: hours, closedDays: Array.isArray(published.closedDays) ? published.closedDays : [],
      holidayClosure: published.holidayClosure || "", legacyOpeningHours: published.openingHours || "",
    },
    settings: {
      ...published,
      description: published.description || "", tagline: published.tagline || "", headline: published.headline || "",
      heroDescription: published.heroDescription || published.description || "", aboutContent: published.aboutContent || published.description || "",
      ctaText: published.ctaText || "Start your journey", primaryColor: published.primaryColor || "#e2b95f",
      secondaryColor: published.secondaryColor || "#151719", accentColor: published.accentColor || published.primaryColor || "#f3d27f",
      themePreference: published.themePreference === "light" ? "light" : "dark", socialLinks: object(published.socialLinks), media,
    },
    facilities: normalizeContent(published.facilities, "legacy-facility"),
    trainers: normalizeContent(published.trainers, "legacy-trainer"),
  };
};

const getWebsiteDraft = (gym) => {
  const base = createWebsiteDraft(gym);
  const saved = object(gym.websiteDraft);
  if (!Object.keys(saved).length) return base;
  const settings = { ...base.settings, ...object(saved.settings) };
  settings.media = { ...base.settings.media, ...object(object(saved.settings).media) };
  for (const key of ["gallery", "facilities", "trainers"]) {
    settings.media[key] = Array.isArray(settings.media[key]) ? settings.media[key] : [];
  }
  return {
    profile: { ...base.profile, ...object(saved.profile), address: { ...base.profile.address, ...safeAddress(object(saved.profile).address) }, openingHours: normalizeHours(saved.profile?.openingHours ?? base.profile.openingHours) },
    settings,
    facilities: normalizeContent(saved.facilities ?? base.facilities, "facility"),
    trainers: normalizeContent(saved.trainers ?? base.trainers, "trainer"),
  };
};

const formatOpeningHours = (profile, previousValue = "") => {
  const hours = object(profile.openingHours);
  const hasStructuredHours = DAYS.some((day) => hours[day]?.closed || hours[day]?.open || hours[day]?.close);
  if (!hasStructuredHours) return profile.legacyOpeningHours || previousValue || "";
  return DAYS.map((day) => {
    const value = object(hours[day]);
    const label = day[0].toUpperCase() + day.slice(1);
    return `${label}: ${value.closed ? "Closed" : `${value.open || "—"}–${value.close || "—"}`}`;
  }).join(" · ");
};

const preparePublishedWebsite = (draft, currentSettings) => {
  const settings = cloneSettings(draft.settings);
  const activeFacilities = draft.facilities.filter((item) => item.isActive).sort((a, b) => a.displayOrder - b.displayOrder);
  const activeTrainers = draft.trainers.filter((item) => item.isActive).sort((a, b) => a.displayOrder - b.displayOrder);
  const media = cloneMedia(settings);
  const activeGallery = media.gallery.filter((item) => item.isActive !== false).sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
  settings.media = { ...media, gallery: activeGallery };
  settings.facilities = activeFacilities;
  settings.trainers = activeTrainers;
  settings.openingHours = formatOpeningHours(draft.profile, currentSettings?.openingHours);
  settings.businessHours = draft.profile.openingHours;
  settings.closedDays = draft.profile.closedDays;
  settings.holidayClosure = draft.profile.holidayClosure;
  settings.establishedYear = draft.profile.establishedYear;
  settings.category = draft.profile.category;
  settings.mapLink = draft.profile.mapLink;
  settings.whatsappNumber = draft.profile.whatsappNumber;
  return settings;
};

const mediaKeys = (settings) => {
  const media = cloneMedia(settings);
  return [media.logo, media.favicon, media.cover, ...media.gallery, ...media.facilities, ...media.trainers]
    .filter((asset) => asset?.key)
    .map((asset) => asset.key);
};

const ensureIds = (records) => records.map((record) => ({ ...record, id: record.id || crypto.randomUUID() }));

module.exports = { DAYS, cloneMedia, cloneSettings, createWebsiteDraft, ensureIds, getWebsiteDraft, mediaKeys, normalizeHours, preparePublishedWebsite };
