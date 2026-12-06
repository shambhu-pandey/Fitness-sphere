require("dotenv/config");

const { sendEmailSetupTest } = require("../services/emailService");

const recipient = process.argv[2]?.trim();
if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
  console.error("Usage: npm run email:verify -- recipient@example.com");
  process.exitCode = 2;
} else {
  sendEmailSetupTest(recipient)
    .then(() => console.log("Email provider authenticated and accepted the test message."))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
