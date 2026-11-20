DROP DATABASE IF EXISTS jds_meatshop;

CREATE DATABASE jds_meatshop;
USE jds_meatshop;

CREATE TABLE users (
    userID INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    passwordHash VARCHAR(255) NOT NULL,
    role ENUM('Cashier', 'StoreManager', 'StoreOwner') NOT NULL,
    createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE meat_cuts (
    productID INT AUTO_INCREMENT PRIMARY KEY,
    cutName VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL,
    unitPricePerKg DECIMAL(10, 2) NOT NULL
);

CREATE TABLE inventory_batches (
    batchID INT AUTO_INCREMENT PRIMARY KEY,
    productID INT NOT NULL,
    availableWeightKg DOUBLE NOT NULL,
    receivedDate DATE NOT NULL,
    expirationDate DATE NOT NULL,
    FOREIGN KEY (productID) REFERENCES meat_cuts(productID) ON DELETE CASCADE
);

CREATE TABLE sales_transactions (
    transactionID INT AUTO_INCREMENT PRIMARY KEY,
    referenceNumber VARCHAR(50) NOT NULL UNIQUE,
    cashierID INT NOT NULL,
    transactionDate DATETIME DEFAULT CURRENT_TIMESTAMP,
    totalAmount DECIMAL(10, 2) NOT NULL,
    paymentType VARCHAR(30) NOT NULL,
    paymentReference VARCHAR(100) NULL,
    FOREIGN KEY (cashierID) REFERENCES users(userID)
);

CREATE TABLE transaction_line_items (
    lineItemID INT AUTO_INCREMENT PRIMARY KEY,
    transactionID INT NOT NULL,
    productID INT NOT NULL,
    batchID INT NOT NULL,
    itemWeight DOUBLE NOT NULL,
    unitPriceAtSale DECIMAL(10, 2) NOT NULL,
    subtotal DECIMAL(10, 2) NOT NULL,
    FOREIGN KEY (transactionID) REFERENCES sales_transactions(transactionID) ON DELETE CASCADE,
    FOREIGN KEY (productID) REFERENCES meat_cuts(productID),
    FOREIGN KEY (batchID) REFERENCES inventory_batches(batchID)
);

CREATE TABLE spoilage_logs (
    spoilageID INT AUTO_INCREMENT PRIMARY KEY,
    batchID INT NOT NULL,
    weightKg DOUBLE NOT NULL,
    reason VARCHAR(255) NOT NULL,
    loggedBy INT NOT NULL,
    loggedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (batchID) REFERENCES inventory_batches(batchID),
    FOREIGN KEY (loggedBy) REFERENCES users(userID)
);

INSERT INTO users (username, passwordHash, role) VALUES 
('cashier1', 'hashed_pass_1', 'Cashier'),
('manager1', 'hashed_pass_2', 'StoreManager'),
('owner1', 'hashed_pass_3', 'StoreOwner');

INSERT INTO meat_cuts (cutName, category, unitPricePerKg) VALUES 
('Liempo', 'Pork', 270.00),
('Paa pigue', 'Pork', 230.00),
('Porkchop', 'Pork', 230.00),
('Kasim w- bones', 'Pork', 230.00),
('Kasim boneless', 'Pork', 240.00),
('Lean meat', 'Pork', 260.00),
('Loin', 'Pork', 260.00),
('Mascara', 'Offal', 200.00),
('Pata front', 'Pork', 200.00),
('Pata back', 'Pork', 200.00),
('Sari (laman loob) & liver', 'Offal', 150.00),
('Large intestine', 'Offal', 50.00);

INSERT INTO inventory_batches (productID, availableWeightKg, receivedDate, expirationDate) VALUES 
(1, 25.00, '2026-11-20', '2026-11-27'),
(2, 20.00, '2026-11-20', '2026-11-27'),
(3, 18.50, '2026-11-20', '2026-11-27'),
(4, 22.00, '2026-11-20', '2026-11-27'),
(5, 15.00, '2026-11-20', '2026-11-27'),
(6, 16.50, '2026-11-20', '2026-11-27'),
(7, 14.00, '2026-11-20', '2026-11-27'),
(8, 12.00, '2026-11-20', '2026-11-27'),
(9, 15.00, '2026-11-20', '2026-11-27'),
(10, 15.00, '2026-11-20', '2026-11-27'),
(11, 10.00, '2026-11-20', '2026-11-24'),
(12, 8.50, '2026-11-20', '2026-11-24');


