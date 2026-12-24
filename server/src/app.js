const express = require('express');
const cors = require('cors');
const { ApiError, errorHandler } = require('./errors');

const app = express();
app.use(cors());          // lets the React app call this server
app.use(express.json());  // reads JSON bodies

app.use('/auth', require('./routes/auth'));
app.use('/technicians', require('./routes/technicians'));
app.use('/customers', require('./routes/customers'));
app.use('/requests', require('./routes/requests'));
if (process.env.DEMO_CLOCK === 'true') {
  app.use('/demo', require('./routes/demo'));
}

// no route matched
app.use(() => {
  throw new ApiError(404, 'NOT_FOUND', 'Page not found');
});
app.use(errorHandler);    // must be last

module.exports = app;