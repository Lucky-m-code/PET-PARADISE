import fs from 'node:fs';
import path from 'node:path';
import {hashPassword,passwordValid,newOtpSecret,encryptOtp,id,normaliseEmail} from './security.mjs';
const envFile=path.resolve(import.meta.dirname,'..','.env');
if(fs.existsSync(envFile))process.loadEnvFile(envFile);
const {db,one,run}=await import('./db.mjs');
const email=normaliseEmail(process.env.ADMIN_EMAIL),password=process.env.ADMIN_PASSWORD;
if(!email||!email.includes('@')||!passwordValid(password)||!process.env.APP_SECRET||process.env.APP_SECRET.length<32){console.error('Set ADMIN_EMAIL, ADMIN_PASSWORD (12+ chars), and APP_SECRET (32+ chars) in .env.');process.exit(1)}
if(one("SELECT id FROM users WHERE email=? AND account_type='admin'",email)){console.error('Account already exists. For safety this command does not elevate or overwrite it.');process.exit(1)}
const otp=newOtpSecret();
run('INSERT INTO users(id,full_name,email,password_hash,role,otp_secret,email_verified,account_type) VALUES(?,?,?,?,?,?,1,?)',id(),process.env.ADMIN_NAME||'Admin',email,await hashPassword(password),'admin',encryptOtp(otp,process.env.APP_SECRET),'admin');
console.log('Admin created. Add this authenticator key to an authenticator app and keep it private:');
console.log(otp);
console.log(`otpauth://totp/Pet%20Paradise:${encodeURIComponent(email)}?secret=${otp}&issuer=Pet%20Paradise&digits=6&period=30`);
console.log('Remove ADMIN_PASSWORD from .env after bootstrap. Admin sign-in requires the 6-digit authenticator code.');
db.close();
