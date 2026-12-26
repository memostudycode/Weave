const express = require('express');
const path = require('path');
const { store } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', require('./routes/api'));

app.get(/.*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const server = app.listen(PORT, () => {
  console.log(`Weave running on http://localhost:${PORT}`);
  console.log('Data stored in ./data/ (local-first, yours to own)');
});

process.on('SIGINT', () => {
  server.close();
  process.exit(0);
});
