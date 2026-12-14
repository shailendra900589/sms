# Super Bond Micro Services Foundation

Use Node.js 22 and npm ci. Copy .env.example to .env.local and set unique passwords and a random session secret before the first start. Run npm run build and npm start. Set DATA_DIR to a private persistent directory outside the checkout. The first start seeds demo records. Credentials for existing users are stored as password hashes in the data directory.
