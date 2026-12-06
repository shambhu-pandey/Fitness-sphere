const notificationService = require("../services/notificationService");

const idPattern = /^[a-f0-9]{24}$/i;
const owner = (req) => ({ gymId: req.gym.id, userId: req.user.id });
const platform = (req) => ({ platformAdminId: req.platformAdmin.id });

const makeHandlers = (scope) => {
  const account = scope === "platform" ? platform : owner;
  const handlers = {
    list: async (req, res, next) => {
      try {
        if (req.query.cursor && !idPattern.test(req.query.cursor)) return res.status(400).json({ success: false, message: "Notification cursor is invalid." });
        const take = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 50);
        const result = await notificationService.listForUser({
          ...account(req), take, cursor: req.query.cursor,
          unreadOnly: req.query.unread === "true",
        });
        return res.json({ success: true, ...result });
      } catch (error) { return next(error); }
    },
    markRead: async (req, res, next) => {
      try {
        if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Notification not found." });
        const result = await notificationService.markRead({ ...account(req), id: req.params.id });
        return result.count ? res.json({ success: true }) : res.status(404).json({ success: false, message: "Notification not found." });
      } catch (error) { return next(error); }
    },
    markAllRead: async (req, res, next) => {
      try {
        const result = await notificationService.markAllRead(account(req));
        return res.json({ success: true, updated: result.count });
      } catch (error) { return next(error); }
    },
    getPreference: async (req, res, next) => {
      try { return res.json({ success: true, preferences: await notificationService.getPreference(account(req)) }); }
      catch (error) { return next(error); }
    },
    savePreference: async (req, res, next) => {
      try {
        const preferences = await notificationService.savePreference({
          ...account(req),
          emailEnabled: req.body?.emailEnabled,
          disabledCategories: req.body?.disabledCategories,
        });
        return res.json({ success: true, preferences: { emailEnabled: preferences.emailEnabled, disabledCategories: preferences.disabledCategories } });
      } catch (error) {
        if (error.code === "NOTIFICATION_PREFERENCE_INVALID") return res.status(400).json({ success: false, message: "Notification preferences are invalid." });
        return next(error);
      }
    },
  };
  return handlers;
};

module.exports = { gymNotificationHandlers: makeHandlers("gym"), platformNotificationHandlers: makeHandlers("platform") };
