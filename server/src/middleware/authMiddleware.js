
const jwt = require("jsonwebtoken");
const User = require("../models/User");

const protect = async (req, res, next) => {
  try {
    const token = req.cookies?.accessToken;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const dbStart = process.hrtime.bigint();
    const user = await User.findById(decoded.userId)
      .select("-passwordHash");
    const dbTime = Number(process.hrtime.bigint() - dbStart) / 1e6;
    console.log(`[DB] User lookup: ${dbTime.toFixed(2)} ms`);

   if (
  !user ||
  user.status !== "active" ||
  decoded.gymId !== user.gymId.toString()
) {
  return res.status(401).json({
    success: false,
    message: "Invalid or inactive user.",
  });
}

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token.",
    });
  }
};

const authorizeRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to access this resource.",
      });
    }

    next();
  };
};

module.exports = { protect, authorizeRoles };

