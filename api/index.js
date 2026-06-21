require('dotenv').config();
// Allow self-signed / intercepted certs (corporate networks, antivirus SSL inspection)
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json());

app.use('/api/auth', require('../routes/auth'));
app.use('/api/students', require('../routes/students'));
app.use('/api/professors', require('../routes/professors'));
app.use('/api/subjects', require('../routes/subjects'));
app.use('/api/sessions', require('../routes/sessions'));
app.use('/api/attendance', require('../routes/attendance'));

app.get('/api/health', (req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));
app.get('/', (req, res) => res.json({ name: 'Attendance API', version: '1.0.0' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));

module.exports = app;
