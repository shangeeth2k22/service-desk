let fixed = null; // tests and the demo can stop the clock at one time

const now = () => (fixed ? new Date(fixed) : new Date());
const setNow = (time) => { fixed = time; };
const isFixed = () => fixed !== null;

module.exports = { now, setNow, isFixed };
