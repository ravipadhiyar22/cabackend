import crypto from 'crypto';
import dotenv from 'dotenv';
dotenv.config();
const ALGORITHM = 'aes-256-cbc';
const IV_LENGTH = 16; // For AES, this is always 16 bytes
const getEncryptionKey = () => {
    const keyHex = process.env.ENCRYPTION_KEY;
    if (!keyHex) {
        throw new Error('ENCRYPTION_KEY is not defined in the environment variables.');
    }
    const key = Buffer.from(keyHex, 'hex');
    if (key.length !== 32) {
        throw new Error('ENCRYPTION_KEY must be exactly 32 bytes (64 hex characters) long.');
    }
    return key;
};
/**
 * Encrypts a plain text string using AES-256-CBC.
 * Returns the format: "iv_hex:encrypted_hex"
 */
export const encrypt = (text) => {
    if (!text)
        return '';
    try {
        const key = getEncryptionKey();
        const iv = crypto.randomBytes(IV_LENGTH);
        const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
        let encrypted = cipher.update(text, 'utf8', 'hex');
        encrypted += cipher.final('hex');
        return `${iv.toString('hex')}:${encrypted}`;
    }
    catch (error) {
        console.error('Encryption failed:', error);
        throw new Error('Encryption failed');
    }
};
/**
 * Decrypts a cipher text string in the format "iv_hex:encrypted_hex" back to plain text.
 */
export const decrypt = (encryptedText) => {
    if (!encryptedText)
        return '';
    try {
        const key = getEncryptionKey();
        const parts = encryptedText.split(':');
        const ivHex = parts[0];
        const encrypted = parts[1];
        if (!ivHex || !encrypted) {
            throw new Error('Invalid encrypted text format.');
        }
        const iv = Buffer.from(ivHex, 'hex');
        const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
        let decrypted = decipher.update(encrypted, 'hex', 'utf8');
        decrypted += decipher.final('utf8');
        return decrypted;
    }
    catch (error) {
        console.error('Decryption failed:', error);
        throw new Error('Decryption failed');
    }
};
//# sourceMappingURL=crypto.js.map