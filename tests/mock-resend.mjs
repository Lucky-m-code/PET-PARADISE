import {appendFileSync} from 'node:fs';

const realFetch=globalThis.fetch;
globalThis.fetch=async (input,options)=>{
 if(input!=='https://api.resend.com/emails')return realFetch(input,options);
 const message=JSON.parse(options.body);
 if(options.headers.Authorization!=='Bearer re_test'||message.from!=='Pet Paradise <orders@canine.example>'){
  return Response.json({message:'Invalid test credentials'},{status:401});
 }
 if(message.to[0]==='reject@canine.example'){
  return Response.json({message:'Test delivery failure'},{status:403});
 }
 appendFileSync(process.env.TEST_MAILBOX,JSON.stringify(message)+'\n');
 return Response.json({id:'test-email-id'});
};
