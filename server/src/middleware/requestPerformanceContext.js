const { AsyncLocalStorage } = require("node:async_hooks");
const performanceContext = new AsyncLocalStorage();

const runWithPerformanceContext = (context, callback) => performanceContext.run(context, callback);
const recordDatabaseCall = () => {
  const context = performanceContext.getStore();
  if (context) context.dbQueryCount += 1;
};

module.exports = { recordDatabaseCall, runWithPerformanceContext };
