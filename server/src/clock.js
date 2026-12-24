let fixed = null; // tests and the demo can stop the clock at one time

const now = () => (fixed ? new Date(fixed) : new Date());
const setNow = (time) => { fixed = time; };

module.exports = { now, setNow };