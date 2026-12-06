const { prisma } = require("../config/prisma");
const { signMedia } = require("./gymWebsiteController");

const safeAddress = (address) => {
  if (!address || typeof address !== "object" || Array.isArray(address)) return null;
  const allowed = ["street", "line1", "line2", "city", "state", "postalCode", "country", "landmark"];
  return Object.fromEntries(allowed.filter((key) => typeof address[key] === "string" && address[key].trim()).map((key) => [key, address[key].trim()]));
};

const getPublicGymSite = async (req, res, next) => {
  try {
    const gym = await prisma.gym.findUnique({ where: { id: req.gym.id }, select: { id: true, gymName: true, slug: true, email: true, phone: true, address: true, logo: true, websiteSettings: true } });
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const settings = gym.websiteSettings && typeof gym.websiteSettings === "object" ? gym.websiteSettings : {};
    const [plans, media] = await Promise.all([
      prisma.membershipPlan.findMany({ where: { gymId: gym.id, status: "active", isPublic: true }, orderBy: [{ price: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, description: true, type: true, durationValue: true, durationUnit: true, price: true, benefits: true } }),
      signMedia(settings, gym),
    ]);
    const safeFacilities = (Array.isArray(settings.facilities) ? settings.facilities : [])
      .filter((item) => typeof item === "string" || item?.isActive !== false)
      .map((item) => typeof item === "string" ? item : ({ id: item.id, name: item.name, description: item.description || "", imageId: item.imageId || null, displayOrder: item.displayOrder || 0 }));
    const safeTrainers = (Array.isArray(settings.trainers) ? settings.trainers : [])
      .filter((item) => typeof item === "string" || item?.isActive !== false)
      .map((item) => typeof item === "string" ? item : ({
        id: item.id, name: item.name, specialization: item.specialization || "", experience: item.experience || "",
        biography: item.biography || "", imageId: item.imageId || null,
        ...(item.showContact ? { contact: item.contact || "" } : {}), displayOrder: item.displayOrder || 0,
      }));
    const safeSettings = {
      description: typeof settings.description === "string" ? settings.description : "",
      tagline: typeof settings.tagline === "string" ? settings.tagline : "",
      headline: typeof settings.headline === "string" ? settings.headline : "",
      heroDescription: typeof settings.heroDescription === "string" ? settings.heroDescription : "",
      aboutContent: typeof settings.aboutContent === "string" ? settings.aboutContent : "",
      ctaText: typeof settings.ctaText === "string" ? settings.ctaText : "Start your journey",
      themePreference: settings.themePreference === "light" ? "light" : "dark",
      template: ["editorial", "performance"].includes(settings.template) ? settings.template : "classic",
      primaryColor: settings.primaryColor || "#e2b95f",
      secondaryColor: settings.secondaryColor || "#151719",
      accentColor: settings.accentColor || settings.primaryColor || "#e2b95f",
      openingHours: typeof settings.openingHours === "string" ? settings.openingHours : "",
      facilities: safeFacilities,
      trainers: safeTrainers,
      establishedYear: Number.isInteger(settings.establishedYear) ? settings.establishedYear : null,
      category: typeof settings.category === "string" ? settings.category : "",
      whatsappNumber: typeof settings.whatsappNumber === "string" ? settings.whatsappNumber : "",
      mapLink: typeof settings.mapLink === "string" && /^https:\/\//i.test(settings.mapLink) ? settings.mapLink : "",
      holidayClosure: typeof settings.holidayClosure === "string" ? settings.holidayClosure : "",
      socialLinks: settings.socialLinks && typeof settings.socialLinks === "object"
        ? Object.fromEntries(Object.entries(settings.socialLinks).filter(([, url]) => typeof url === "string" && /^https:\/\//i.test(url))) : {},
      media,
    };
    return res.json({ success: true, gym: { name: gym.gymName, slug: gym.slug, email: gym.email, phone: gym.phone, address: safeAddress(gym.address) }, settings: safeSettings, plans: plans.map((plan) => ({ ...plan, price: Number(plan.price) })) });
  } catch (error) { return next(error); }
};

const listPublicMedia = (key) => async (req, res, next) => {
  try {
  const gym = await prisma.gym.findUnique({ where: { id: req.gym.id }, select: { id: true, logo: true, websiteSettings: true } });
  if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
  const mediaKey = key === "cover" ? "cover" : key;
  const settings = { media: await signMedia(gym.websiteSettings || {}, gym, mediaKey) };
  const entries = key === "cover" ? [settings.media.cover].filter(Boolean) : settings.media[key] || [];
  return res.json({ success: true, [key]: entries });
  } catch (error) { return next(error); }
};

module.exports = { getPublicGymSite, listPublicMedia, safeAddress };
