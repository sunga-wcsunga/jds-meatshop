const { MongoClient } = require('mongodb');
require('dotenv').config();

const uri = process.env.MONGODB_URI;
const databaseName = process.env.MONGODB_DATABASE || 'jds_meatshop';

let client;
let database;

async function connectDatabase() {
  if (database) return database;
  if (!uri) throw new Error('MONGODB_URI is not configured.');

  client = new MongoClient(uri, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10000,
  });
  await client.connect();
  await client.db(databaseName).command({ ping: 1 });
  database = client.db(databaseName);
  return database;
}

function getDatabase() {
  if (!database) throw new Error('Database connection is not initialized.');
  return database;
}

function getClient() {
  if (!client) throw new Error('MongoDB client is not initialized.');
  return client;
}

async function closeDatabase() {
  if (client) await client.close();
  client = undefined;
  database = undefined;
}

module.exports = { connectDatabase, getDatabase, getClient, closeDatabase };
