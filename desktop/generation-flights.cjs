function flights(job) {
  const values = Object.values(job?.inFlights || {});
  if (job?.inFlight && !values.some(row => row.attemptId === job.inFlight.attemptId)) values.unshift(job.inFlight);
  return values;
}
function normalizeFlights(job) {
  job.inFlights = Object.fromEntries(flights(job).map(row => [row.attemptId, row]));
  job.inFlight = Object.values(job.inFlights)[0] || null;
  return job.inFlights;
}
function addFlight(job, flight) {
  normalizeFlights(job);
  if (flights(job).some(row => row.assetId === flight.assetId && row.attemptId !== flight.attemptId)) throw new Error('同一资产已有未完成请求');
  job.inFlights[flight.attemptId] = flight; job.inFlight ||= flight;
  return flight;
}
function clearFlight(job, flight) {
  normalizeFlights(job); delete job.inFlights[flight.attemptId];
  job.inFlight = Object.values(job.inFlights)[0] || null;
}
function findFlight(job, trace) {
  return flights(job).find(row => row.callId === trace.callId && row.attemptId === trace.attemptId);
}
module.exports = { flights, normalizeFlights, addFlight, clearFlight, findFlight };
