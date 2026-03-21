const express = require('express')
const http = require('http')
const path = require('path')
const mongoose = require('mongoose');
const helmet = require('helmet')
const morgan = require('morgan')
const cors = require('cors')
const bodyParser = require('body-parser')
require('dotenv').config();
const passportLib = require('passport');
const { initializeSocket } = require('./socket');

const response = require('./middleware/response');

const app = express();

// Security middleware
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));

// HTTP request logger
app.use(morgan('dev'))

// CORS configuration
const allowedOrigins = process.env.FRONTEND_URL
  ? process.env.FRONTEND_URL.split(',').map(s => s.trim()).filter(Boolean)
  : ['http://localhost:3000'];

app.use(cors({
    origin: allowedOrigins,
    credentials: true
}));

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({extended:true}));

// Response middleware
app.use(response);

// Initialize passport
app.use(passportLib.initialize());

// MongoDB connection
mongoose.connect(process.env.MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
}).then(() => console.log('MongoDB connected'))
.catch(err => console.error('MongoDB connection error:', err));

// API Routes
app.use('/api/auth', require('./routes/auth'))
app.use('/api/doctor', require('./routes/doctor'))
app.use('/api/patient', require('./routes/patient'))
app.use('/api/appointment', require('./routes/appointment'))
app.use('/api/payment',require('./routes/payment'))

// Health check
app.get('/health', (req,res) => res.ok({
  time: new Date().toISOString(),
  server: 'Backend Server',
  status: 'Running',
  clientIP: req.ip
}, 'OK'))

// Serve static frontend files in production
const frontendPath = path.join(__dirname, '..', 'frontend', 'out');
app.use(express.static(frontendPath));

// SPA fallback — serve index.html for all non-API routes
app.get('*', (req, res) => {
  // Don't catch API routes
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ message: 'API route not found' });
  }

  // Try to serve the exact HTML file first (e.g., /doctor/dashboard -> /doctor/dashboard.html)
  const htmlFile = path.join(frontendPath, req.path + '.html');
  res.sendFile(htmlFile, (err) => {
    if (err) {
      // Fallback to index.html for client-side routing
      res.sendFile(path.join(frontendPath, 'index.html'), (err2) => {
        if (err2) {
          res.status(404).send('Page not found');
        }
      });
    }
  });
});

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);
initializeSocket(server);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\nServer started on port ${PORT}`);
});
