import {randomBytes} from 'node:crypto';
import webpush from 'web-push';
const k=webpush.generateVAPIDKeys();
console.log('APP_PASSWORD='+randomBytes(24).toString('base64url')+'\nSESSION_SECRET='+randomBytes(32).toString('hex')+'\nWORKER_SECRET='+randomBytes(32).toString('hex')+'\nVAPID_PUBLIC_KEY='+k.publicKey+'\nVAPID_PRIVATE_KEY='+k.privateKey);
