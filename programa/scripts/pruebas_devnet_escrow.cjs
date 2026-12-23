// Adversarial + happy-path tests against the DEPLOYED minimal sides_escrow on devnet (Chain Detective, 3 Dec 2026).
// Keys from ~/.config/chain-detective/sides (never printed). Fee payer + rent payer = devnet operator.
// Env: PID (program id, default 3cUV…), ADMIN_KEY (upgrade authority key file, default devnet-minimo-admin.json), OUT (json path)
// Run: NODE_PATH=<node_modules with @solana/web3.js 1.98 + @solana/spl-token> node programa/scripts/pruebas_devnet_escrow.cjs
// Needs the devnet keys (operator, arbiter, buyer, seller, faucet, deployer, upgrade authority) in ~/.config/chain-detective/sides.
// Temporarily sets release 5 s / dispute timeout 25 s / fees 1 % and pauses for a few seconds, then restores the config (D0–D7).
const {W,spl,fs,crypto,K,ld,c}=require('./_devnet_helper.cjs');
const {PublicKey,Keypair,TransactionInstruction,Transaction,SystemProgram}=W;
const PID=new PublicKey(process.env.PID||'3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH');
const BPF=new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const PROGDATA=PublicKey.findProgramAddressSync([PID.toBuffer()],BPF)[0];
const OLD_PID=new PublicKey('5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2'),OLD_PD=PublicKey.findProgramAddressSync([OLD_PID.toBuffer()],BPF)[0];
const MINT=new PublicKey('4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn');
const TOKEN=spl.TOKEN_PROGRAM_ID, T22=spl.TOKEN_2022_PROGRAM_ID;
const admin=ld(process.env.ADMIN_KEY||'devnet-minimo-admin.json'),op=ld('devnet-operator.json'),arb=ld('devnet-arbiter.json'),buyer=ld('devnet-buyer.json'),seller=ld('devnet-seller.json'),faucet=ld('devnet-faucet.json'),deployer=ld('devnet-deployer.json');
const evil=Keypair.generate();
const disc=n=>crypto.createHash('sha256').update('global:'+n).digest().subarray(0,8);
const cfgPda=PublicKey.findProgramAddressSync([Buffer.from('config')],PID)[0];
const orderPda=(b,id)=>{const x=Buffer.alloc(8);x.writeBigUInt64LE(BigInt(id));return PublicKey.findProgramAddressSync([Buffer.from('order'),b.toBuffer(),x],PID)[0]};
const vaultPda=o=>PublicKey.findProgramAddressSync([Buffer.from('vault'),o.toBuffer()],PID)[0];
const M=(p,s,w)=>({pubkey:p,isSigner:s,isWritable:w});
const ata=(m,o)=>spl.getAssociatedTokenAddressSync(m,o,true);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const big=(k,v)=>typeof v==='bigint'?v.toString():v;
let CFG;
async function readCfg(){const a=await c.getAccountInfo(cfgPda);const d=a.data.subarray(8);const P=o=>new PublicKey(d.subarray(o,o+32));
 return {operator:P(0),arbiter:P(32),treasury:P(64),bfee:d.readUInt16LE(96),sfee:d.readUInt16LE(98),delay:d.readBigInt64LE(100),timeout:d.readBigInt64LE(108),paused:d[116]===1};}
async function chainNow(){const s=await c.getSlot('confirmed');return await c.getBlockTime(s);}
const R=[];
async function send(ixs,signers,{expect=null,name}={}){
 const uniq=[op,...signers].filter((k,i,a)=>a.findIndex(x=>x.publicKey.equals(k.publicKey))===i);
 let sig,st=null,logs=[],meta=null,landed=false;
 for(let attempt=0;attempt<3&&!landed;attempt++){ // a transaction that never lands is retried with a new blockhash, never counted
  const bh=await c.getLatestBlockhash('confirmed');const tx=new Transaction({feePayer:op.publicKey,blockhash:bh.blockhash,lastValidBlockHeight:bh.lastValidBlockHeight});
  tx.add(...ixs);tx.sign(...uniq);
  try{sig=await c.sendRawTransaction(tx.serialize(),{skipPreflight:true,maxRetries:5});}catch(e){const r={name,pass:false,expect,got:'send_error:'+String(e.message).slice(0,160)};R.push(r);console.log(JSON.stringify(r));return r;}
  for(let i=0;i<60;i++){const t=await c.getTransaction(sig,{commitment:'confirmed',maxSupportedTransactionVersion:0});if(t){meta=t.meta;logs=t.meta.logMessages||[];st={err:t.meta.err};landed=true;break;}
   if((await c.getBlockHeight('confirmed'))>bh.lastValidBlockHeight)break;await sleep(1000);}
 }
 if(!landed){const r={name,pass:false,expect,got:'NOT_LANDED',sig};R.push(r);console.log(JSON.stringify(r));return r;}
 const m=logs.join('\n').match(/Error Code: (\w+)/);const el=logs.filter(l=>/already in use|Error|failed|invalid|insufficient|mismatch/i.test(l)).slice(-1)[0]||'';let got=st&&st.err?((m?m[1]:JSON.stringify(st.err))+' :: '+el.slice(0,140)):'SUCCESS';
 const pass=expect===null?got==='SUCCESS':(got!=='SUCCESS'&&(got===expect||got.includes(expect)));
 const r={name,expect:expect||'SUCCESS',got,pass,sig};R.push(r);console.log(JSON.stringify(r));r.logs=logs;r.meta=meta;return r;}
function check(name,expect,got,pass){const r={name,expect:String(expect),got:String(got),pass:!!pass};R.push(r);console.log(JSON.stringify(r));return r;}
// ---- instruction builders (same layout as api/_chain.js) ----
function ixCreate({buyerK=buyer.publicKey,buyerSigns=true,operatorK=op.publicKey,mint=MINT,buyerToken,id,sellerK=seller.publicKey,price,end,tokenProgram=TOKEN,config=cfgPda,vault}){
 const order=orderPda(buyerK,id);const d=Buffer.alloc(56);d.writeBigUInt64LE(BigInt(id),0);sellerK.toBuffer().copy(d,8);d.writeBigUInt64LE(BigInt(price),40);d.writeBigInt64LE(BigInt(end),48);
 return {order,ix:new TransactionInstruction({programId:PID,data:Buffer.concat([disc('create_order'),d]),keys:[M(buyerK,buyerSigns,false),M(operatorK,true,true),M(config,false,false),M(mint,false,false),M(buyerToken||ata(MINT,buyerK),false,true),M(order,false,true),M(vault||vaultPda(order),false,true),M(tokenProgram,false,false),M(SystemProgram.programId,false,false)]})};}
const ixDispute=(b,order)=>new TransactionInstruction({programId:PID,data:disc('open_dispute'),keys:[M(b,true,false),M(cfgPda,false,false),M(order,false,true)]});
function ixSettle(name,caller,order,o={}){
 return new TransactionInstruction({programId:PID,data:Buffer.concat([disc(name),o.extra||Buffer.alloc(0)]),keys:[M(caller,true,false),M(cfgPda,false,false),M(order,false,true),M(o.vault||vaultPda(order),false,true),
 M(o.buyerToken||ata(MINT,buyer.publicKey),false,true),M(o.sellerToken||ata(MINT,seller.publicKey),false,true),M(o.treasury||CFG.treasury,false,true),M(o.rentPayer||op.publicKey,false,true),M(o.tokenProgram||TOKEN,false,false),
 // 5-dic: seller collateral accounts of the order (PDA "bond"+order and its vault), always passed; empty when there is none
 ...(()=>{const b=PublicKey.findProgramAddressSync([Buffer.from('bond'),order.toBuffer()],PID)[0];return [M(b,false,true),M(PublicKey.findProgramAddressSync([Buffer.from('bond_vault'),b.toBuffer()],PID)[0],false,true)];})()]});}
const bps=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b};
function ixConfigure(signerK,{operator=CFG.operator,arbiter=CFG.arbiter,treasury=CFG.treasury,treasuryAcc,bfee=CFG.bfee,sfee=CFG.sfee,delay=CFG.delay,timeout=CFG.timeout,paused=false,program=PID,programData=PROGDATA}={}){
 const d=Buffer.alloc(32*3+2+2+8+8+1);let o=0;operator.toBuffer().copy(d,o);o+=32;arbiter.toBuffer().copy(d,o);o+=32;treasury.toBuffer().copy(d,o);o+=32;d.writeUInt16LE(bfee,o);o+=2;d.writeUInt16LE(sfee,o);o+=2;d.writeBigInt64LE(BigInt(delay),o);o+=8;d.writeBigInt64LE(BigInt(timeout),o);o+=8;d[o]=paused?1:0;
 return new TransactionInstruction({programId:PID,data:Buffer.concat([disc('configure'),d]),keys:[M(signerK,true,true),M(cfgPda,false,true),M(treasuryAcc||treasury,false,false),M(program,false,false),M(programData,false,false),M(SystemProgram.programId,false,false)]});}
async function bal(a){try{return BigInt((await c.getTokenAccountBalance(a)).value.amount)}catch(_){return null}}
const EV=crypto.createHash('sha256').update('event:Settled').digest().subarray(0,8);
function settledEvent(logs){for(const l of logs||[]){const m=/^Program data: ([A-Za-z0-9+/=]+)$/.exec(l);if(!m)continue;const b=Buffer.from(m[1],'base64');if(b.length>=67&&b.subarray(0,8).equals(EV))return{order:new PublicKey(b.subarray(8,40)).toBase58(),reason:b[40],share:b.readUInt16LE(41),to_seller:b.readBigUInt64LE(43),to_buyer:b.readBigUInt64LE(51),to_treasury:b.readBigUInt64LE(59)};}return null;}
const base=BigInt(Date.now())*1000n+BigInt(Math.floor(Math.random()*1000));let n=0;const nid=()=>base+BigInt(++n);
(async()=>{
 CFG=await readCfg();const ORIG=Object.assign({},CFG);
 const now=await chainNow();console.log('chain now',now,'program',PID.toBase58());
 const bATA=ata(MINT,buyer.publicKey),sATA=ata(MINT,seller.publicKey),eATA=ata(MINT,evil.publicKey);
 await send([SystemProgram.transfer({fromPubkey:op.publicKey,toPubkey:evil.publicKey,lamports:30_000_000}),spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey,bATA,buyer.publicKey,MINT),spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey,sATA,seller.publicKey,MINT),spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey,eATA,evil.publicKey,MINT),
  spl.createMintToCheckedInstruction(MINT,bATA,faucet.publicKey,50_000_000n,6)],[faucet],{name:'setup: fund buyer 50 test USDC + ATAs + 0.03 SOL to the attacker'});
 const fake=Keypair.generate();const rentMint=await c.getMinimumBalanceForRentExemption(82);
 const fbATA=ata(fake.publicKey,buyer.publicKey),fsATA=ata(fake.publicKey,seller.publicKey);
 await send([SystemProgram.createAccount({fromPubkey:op.publicKey,newAccountPubkey:fake.publicKey,lamports:rentMint,space:82,programId:TOKEN}),spl.createInitializeMint2Instruction(fake.publicKey,6,evil.publicKey,null),
  spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey,fbATA,buyer.publicKey,fake.publicKey),spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey,fsATA,seller.publicKey,fake.publicKey),
  spl.createMintToCheckedInstruction(fake.publicKey,fbATA,evil.publicKey,100_000_000n,6)],[fake,evil],{name:'setup: attacker fake mint'});
 const end=now+3*86400;let x;
 // ===== A. create_order =====
 x=ixCreate({id:nid(),price:1_000_000,end,operatorK:evil.publicKey});await send([x.ix],[buyer,evil],{name:'A1 create_order co-signed by a non-operator (attacker picks seller/dates)',expect:'Unauthorized'});
 x=ixCreate({id:nid(),price:1_000_000,end,mint:fake.publicKey,buyerToken:fbATA});await send([x.ix],[buyer],{name:'A2 create_order with an attacker mint',expect:'WrongMint'});
 x=ixCreate({id:nid(),price:1_000_000,end,buyerToken:fbATA});await send([x.ix],[buyer],{name:'A3 pay from a token account of another mint (token program MintMismatch 0x3)',expect:'"Custom":3'});
 x=ixCreate({id:nid(),price:1_000_000,end,buyerToken:sATA});await send([x.ix],[buyer],{name:'A4 debit the seller token account (token program OwnerMismatch 0x4)',expect:'"Custom":4'});
 x=ixCreate({id:nid(),price:1_000_000,end,sellerK:buyer.publicKey});await send([x.ix],[buyer],{name:'A5 seller == buyer',expect:'InvalidArgs'});
 x=ixCreate({id:nid(),price:1_000_000,end,sellerK:PublicKey.default});await send([x.ix],[buyer],{name:'A6 seller = 111…1 (default key)',expect:'InvalidArgs'});
 x=ixCreate({id:nid(),price:0,end});await send([x.ix],[buyer],{name:'A7 price 0',expect:'InvalidArgs'});
 x=ixCreate({id:nid(),price:'1000000000001',end});await send([x.ix],[buyer],{name:'A8 price above MAX_PRICE',expect:'InvalidArgs'});
 x=ixCreate({id:nid(),price:'18446744073709551615',end});await send([x.ix],[buyer],{name:'A9 price u64::MAX (overflow attempt)',expect:'InvalidArgs'});
 x=ixCreate({id:nid(),price:1_000_000,end:now-60});await send([x.ix],[buyer],{name:'A10 event end in the past (instant release)',expect:'InvalidArgs'});
 x=ixCreate({id:nid(),price:1_000_000,end:now+401*86400});await send([x.ix],[buyer],{name:'A11 event end beyond the 400-day horizon',expect:'InvalidArgs'});
 x=ixCreate({id:nid(),price:(await bal(bATA))+1n,end});await send([x.ix],[buyer],{name:'A12 price above buyer balance (token program InsufficientFunds 0x1)',expect:'"Custom":1'});
 x=ixCreate({id:nid(),price:1_000_000,end,tokenProgram:T22});await send([x.ix],[buyer],{name:'A13 Token-2022 program passed as token_program',expect:'InvalidProgramId'});
 x=ixCreate({id:nid(),price:1_000_000,end,buyerSigns:false});await send([x.ix],[],{name:'A14 operator alone (buyer does not sign) tries to debit the buyer',expect:'AccountNotSigner'});
 x=ixCreate({id:nid(),price:1_000_000,end});x=ixCreate({id:nid(),price:1_000_000,end,vault:vaultPda(x.order===undefined?op.publicKey:orderPda(seller.publicKey,1))});await send([x.ix],[buyer],{name:'A17 vault at an address that is not the order\'s vault PDA',expect:'ConstraintSeeds'});
 {const id=nid();const y=ixCreate({id,price:1_000_000,end});y.ix.keys[5].pubkey=orderPda(seller.publicKey,id);y.ix.keys[6].pubkey=vaultPda(y.ix.keys[5].pubkey);await send([y.ix],[buyer],{name:'A18 order PDA of another buyer (seeds mismatch)',expect:'ConstraintSeeds'});}
 x=ixCreate({id:nid(),price:1_000_000,end,config:op.publicKey});await send([x.ix],[buyer],{name:'A15 fake config (system account) passed as config',expect:'AccountOwnedByWrongProgram'});
 // ===== B. order A =====
 const idA=nid();const A=ixCreate({id:idA,price:1_234_567,end});
 const b0={buyer:await bal(bATA),seller:await bal(sATA),tre:await bal(CFG.treasury)};
 await send([A.ix],[buyer],{name:'B0 create order A (1.234567 USDC, event in 3 days)'});
 x=ixCreate({id:nid(),price:1_000_000,end,config:A.order});await send([x.ix],[buyer],{name:'A16 an Order account passed as config (type confusion)',expect:'AccountDiscriminatorMismatch'});
 {const r1=await send([ixCreate({id:idA,price:1_000_000,end}).ix],[buyer],{name:'B1 reuse order id while open (System Program 0x0 = account already in use)',expect:'"Custom":0'});
  check('B1b the logs of B1 say "already in use"','true',String((r1.logs||[]).some(l=>/already in use/.test(l))),(r1.logs||[]).some(l=>/already in use/.test(l)));}
 for(const gone of ['mark_delivered','confirm_received','cancel_by_seller','refund_undelivered','update_config','initialize_config'])
  await send([new TransactionInstruction({programId:PID,data:disc(gone),keys:[M(buyer.publicKey,true,false),M(cfgPda,false,true),M(A.order,false,true)]})],[buyer],{name:'B2 removed instruction '+gone+' does not exist',expect:'InstructionFallbackNotFound'});
 await send([ixSettle('auto_release',evil.publicKey,A.order)],[evil],{name:'B4 auto_release before release_at',expect:'TooEarly'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(10000)})],[arb],{name:'B6 arbiter resolves a non-disputed order',expect:'NotDisputed'});
 await send([ixSettle('refund_stale_dispute',evil.publicKey,A.order)],[evil],{name:'B7 refund_stale_dispute on a non-disputed order',expect:'NotDisputed'});
 await send([ixSettle('resolve_dispute',buyer.publicKey,A.order,{extra:bps(10000)})],[buyer],{name:'B10 buyer releases early without a dispute',expect:'NotDisputed'});
 await send([ixDispute(seller.publicKey,A.order)],[seller],{name:'B13 seller opens a dispute',expect:'Unauthorized'});
 await send([ixDispute(evil.publicKey,A.order)],[evil],{name:'B13b stranger opens a dispute',expect:'Unauthorized'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(10000),sellerToken:eATA})],[arb],{name:'B14 payout redirected to an attacker token account',expect:'WrongOwner'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(10000),buyerToken:eATA})],[arb],{name:'B14b refund redirected to an attacker token account',expect:'WrongOwner'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(10000),treasury:eATA})],[arb],{name:'B15 fake treasury',expect:'WrongAccount'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(10000),rentPayer:evil.publicKey})],[arb],{name:'B16 rent redirected to the attacker',expect:'WrongAccount'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(10000),tokenProgram:T22})],[arb],{name:'B19 Token-2022 program in settlement',expect:'InvalidProgramId'});
 const idA2=nid();const A2=ixCreate({id:idA2,price:1_000_000,end});
 await send([A2.ix],[buyer],{name:'B20 create order A2'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(10000),vault:vaultPda(A2.order)})],[arb],{name:'B21 settle A using the vault of order A2',expect:'ConstraintSeeds'});
 await send([ixDispute(buyer.publicKey,A.order)],[buyer],{name:'B22 buyer opens dispute on A'});
 await send([ixSettle('auto_release',evil.publicKey,A.order)],[evil],{name:'B23 auto_release of a disputed order',expect:'Disputed'});
 await send([ixSettle('resolve_dispute',evil.publicKey,A.order,{extra:bps(10000)})],[evil],{name:'B24 stranger resolves the dispute',expect:'Unauthorized'});
 await send([ixSettle('resolve_dispute',seller.publicKey,A.order,{extra:bps(10000)})],[seller],{name:'B25 seller resolves own dispute',expect:'Unauthorized'});
 await send([ixSettle('resolve_dispute',buyer.publicKey,A.order,{extra:bps(0)})],[buyer],{name:'B25b buyer refunds himself (share 0)',expect:'Unauthorized'});
 await send([ixSettle('resolve_dispute',buyer.publicKey,A.order,{extra:bps(9999)})],[buyer],{name:'B25c buyer keeps 0.01 % (share 9999)',expect:'Unauthorized'});
 await send([ixSettle('resolve_dispute',op.publicKey,A.order,{extra:bps(0)})],[],{name:'B25d operator resolves',expect:'Unauthorized'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(10001)})],[arb],{name:'B26 split 10001 bps',expect:'InvalidArgs'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(65535)})],[arb],{name:'B27 split 65535 bps',expect:'InvalidArgs'});
 await send([ixSettle('refund_stale_dispute',evil.publicKey,A.order)],[evil],{name:'B28 safety-net refund before the timeout',expect:'TooEarly'});
 await send([ixDispute(buyer.publicKey,A.order)],[buyer],{name:'B29 open dispute twice',expect:'Disputed'});
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(3333),buyerToken:fbATA})],[arb],{name:'B29b refund into the buyer\'s token account of a fake mint (6-dic: refused by the program\'s ATA check, WrongOwner, before the token program\'s MintMismatch)',expect:'WrongOwner'});
 const rs=await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(3333)})],[arb],{name:'B30 arbiter splits A 33.33 % to the seller (rounding)'});
 let b1={buyer:await bal(bATA),seller:await bal(sATA),tre:await bal(CFG.treasury)};
 for(let k=0;k<10&&(b1.seller===b0.seller||b1.tre===b0.tre);k++){await new Promise(r=>setTimeout(r,1500));b1={buyer:await bal(bATA),seller:await bal(sATA),tre:await bal(CFG.treasury)};} // 6-dic: RPC read lag right after confirmation
 const price=1_234_567n,bf=price*250n/10000n,sf=price*250n/10000n,sg=price*3333n/10000n,sfp=sf*3333n/10000n,bfp=bf*3333n/10000n;
 const exp={seller:sg-sfp,tre:sfp+bfp,buyerNet:-(price+bf)+(price+bf-(sg-sfp)-(sfp+bfp))-1_025_000n};
 const got={seller:b1.seller-b0.seller,tre:b1.tre-b0.tre,buyerNet:b1.buyer-b0.buyer};
 check('B31 split arithmetic: exact amounts, conserved (buyerNet includes A2 still escrowed −1.025)',JSON.stringify(exp,big),JSON.stringify(got,big),got.seller===exp.seller&&got.tre===exp.tre&&got.buyerNet===exp.buyerNet);
 const ev=settledEvent(rs.logs);
 check('B31b Settled event: reason 1 (arbiter), share 3333, amounts = balances',JSON.stringify({reason:1,share:3333,to_seller:exp.seller,to_treasury:exp.tre},big),JSON.stringify(ev,big),ev&&ev.order===A.order.toBase58()&&ev.reason===1&&ev.share===3333&&ev.to_seller===exp.seller&&ev.to_treasury===exp.tre&&ev.to_buyer===price+bf-exp.seller-exp.tre);
 const vA=await c.getAccountInfo(vaultPda(A.order)),oA=await c.getAccountInfo(A.order);
 check('B32 order + vault closed after settlement','both closed','order '+(oA?'open':'closed')+', vault '+(vA?'open':'closed'),!oA&&!vA);
 await send([ixSettle('resolve_dispute',arb.publicKey,A.order,{extra:bps(10000)})],[arb],{name:'B33 resolve A again (double settlement)',expect:'AccountNotInitialized'});
 await send([ixDispute(buyer.publicKey,A2.order)],[buyer],{name:'B34a buyer opens dispute on A2'});
 await send([ixSettle('resolve_dispute',buyer.publicKey,A2.order,{extra:bps(10000)}),ixSettle('resolve_dispute',buyer.publicKey,A2.order,{extra:bps(10000)})],[buyer],{name:'B34 buyer withdraws twice in the SAME transaction',expect:'AccountNotInitialized'});
 const s0=await bal(sATA),t0=await bal(CFG.treasury);
 const w=await send([ixSettle('resolve_dispute',buyer.publicKey,A2.order,{extra:bps(10000)})],[buyer],{name:'B35 buyer withdraws the complaint ("it works now", positive)'});
 const s1=await bal(sATA),t1=await bal(CFG.treasury),ev2=settledEvent(w.logs);
 check('B35b withdrawal pays like a release: seller +0.975, treasury +0.05, event reason 0','seller +975000, treasury +50000, reason 0','seller +'+(s1-s0)+', treasury +'+(t1-t0)+', reason '+(ev2&&ev2.reason),(s1-s0)===975000n&&(t1-t0)===50000n&&ev2&&ev2.reason===0);
 await send([ixSettle('resolve_dispute',buyer.publicKey,A2.order,{extra:bps(10000)})],[buyer],{name:'B36 withdraw A2 again after close',expect:'AccountNotInitialized'});
 // ===== C. configure (admin = upgrade authority) =====
 await send([ixConfigure(evil.publicKey,{arbiter:evil.publicKey})],[evil],{name:'C1 stranger configure (become arbiter)',expect:'Unauthorized'});
 await send([ixConfigure(op.publicKey,{arbiter:op.publicKey})],[],{name:'C2 operator configure (become arbiter)',expect:'Unauthorized'});
 await send([ixConfigure(arb.publicKey,{operator:arb.publicKey})],[arb],{name:'C2b arbiter configure',expect:'Unauthorized'});
 await send([ixConfigure(deployer.publicKey,{arbiter:deployer.publicKey,programData:OLD_PD})],[deployer],{name:'C3 configure with the ProgramData of another program the signer controls (old 5ZN2)',expect:'Unauthorized'});
 await send([ixConfigure(deployer.publicKey,{arbiter:deployer.publicKey,program:OLD_PID,programData:OLD_PD})],[deployer],{name:'C3b … and that program\'s id as program account',expect:'InvalidProgramId'});
 await send([ixConfigure(admin.publicKey,{bfee:1001})],[admin],{name:'C4 admin sets buyer fee 10.01 %',expect:'InvalidArgs'});
 await send([ixConfigure(admin.publicKey,{delay:30*86400+1})],[admin],{name:'C5 admin sets release delay > 30 d',expect:'InvalidArgs'});
 await send([ixConfigure(admin.publicKey,{delay:-1})],[admin],{name:'C5b admin sets a negative release delay',expect:'InvalidArgs'});
 await send([ixConfigure(admin.publicKey,{timeout:0})],[admin],{name:'C6 admin sets dispute timeout 0',expect:'InvalidArgs'});
 await send([ixConfigure(admin.publicKey,{timeout:90*86400+1})],[admin],{name:'C6b admin sets dispute timeout > 90 d',expect:'InvalidArgs'});
 await send([ixConfigure(admin.publicKey,{operator:PublicKey.default})],[admin],{name:'C7 admin sets operator = 111…1',expect:'InvalidArgs'});
 await send([ixConfigure(admin.publicKey,{treasury:fbATA})],[admin],{name:'C8 treasury of a different mint',expect:'WrongMint'});
 await send([ixConfigure(admin.publicKey,{treasuryAcc:sATA})],[admin],{name:'C8b treasury account ≠ treasury in the args',expect:'InvalidArgs'});
 // ===== D. timed paths: temporary config window (restored right after) =====
 const T0=await chainNow();
 await send([ixConfigure(admin.publicKey,{delay:5,timeout:25,bfee:100,sfee:100})],[admin],{name:'D0 TEMP config: release 5 s, dispute timeout 25 s, fees 1 %/1 %'});
 const t=await chainNow();const eB=t+30;
 const idB=nid(),B=ixCreate({id:idB,price:1_000_000,end:eB});
 const idC=nid(),Cc=ixCreate({id:idC,price:1_000_000,end:t+600});
 await send([B.ix],[buyer],{name:'D1 order B (release_at = end + 5 s, fees 1 %)'});
 await send([Cc.ix,ixDispute(buyer.publicKey,Cc.order)],[buyer],{name:'D2 order C paid + disputed in one tx (refund_at = +25 s)'});
 await send([ixConfigure(admin.publicKey,{delay:5,timeout:25,bfee:100,sfee:100,paused:true})],[admin],{name:'D3 TEMP pause'});
 await send([ixCreate({id:nid(),price:1_000_000,end:t+600}).ix],[buyer],{name:'D4 create while paused',expect:'Paused'});
 await send([ixSettle('auto_release',evil.publicKey,B.order)],[evil],{name:'D5 while paused, open orders still settle normally (auto_release still only blocked by time)',expect:'TooEarly'});
 await send([ixConfigure(admin.publicKey,{delay:ORIG.delay,timeout:ORIG.timeout,bfee:ORIG.bfee,sfee:ORIG.sfee,paused:ORIG.paused})],[admin],{name:'D6 RESTORE original config'});
 if(!ORIG.paused){const pz=(await readCfg()).paused;check('D6b 22-dic: configure alone never starts it again','paused',pz?'paused':'running',pz);
  const un=k=>new TransactionInstruction({programId:PID,data:disc('unpause'),keys:[M(k,true,false),M(cfgPda,false,true),M(PID,false,false),M(PROGDATA,false,false)]});
  await send([un(op.publicKey)],[],{name:'D6c operator tries to unpause',expect:'Unauthorized'});await send([un(admin.publicKey)],[admin],{name:'D6d unpause by the upgrade authority'});}
 const after=await readCfg();const same=['operator','arbiter','treasury'].every(k=>after[k].equals(ORIG[k]))&&after.delay===ORIG.delay&&after.timeout===ORIG.timeout&&after.paused===ORIG.paused&&after.bfee===ORIG.bfee&&after.sfee===ORIG.sfee;
 const r7=check('D7 config identical to the original after restore','true',String(same),same);r7.window_s=(await chainNow())-T0;
 await send([ixSettle('auto_release',evil.publicKey,B.order)],[evil],{name:'D8 auto_release B before release_at',expect:'TooEarly'});
 await send([ixSettle('refund_stale_dispute',evil.publicKey,Cc.order)],[evil],{name:'D9 stale refund C before refund_at',expect:'TooEarly'});
 while((await chainNow())<eB+8)await sleep(3000);
 await send([ixDispute(buyer.publicKey,B.order)],[buyer],{name:'D11 open dispute on B after release_at (race vs auto_release)',expect:'TooLate'});
 await send([ixSettle('resolve_dispute',arb.publicKey,Cc.order,{extra:bps(10000)})],[arb],{name:'D14 arbiter pays the seller after the dispute deadline',expect:'TooLate'});
 await send([ixSettle('resolve_dispute',buyer.publicKey,Cc.order,{extra:bps(10000)})],[buyer],{name:'D14b buyer withdraws after the dispute deadline',expect:'TooLate'});
 await send([ixSettle('auto_release',evil.publicKey,Cc.order)],[evil],{name:'D15 auto_release on disputed C after its release time',expect:'Disputed'});
 await send([spl.createMintToCheckedInstruction(MINT,vaultPda(B.order),faucet.publicKey,7n,6)],[faucet],{name:'D15b a third party donates 7 base units into B\'s vault'});
 const bb=await bal(bATA),sb0=await bal(sATA),tb0=await bal(CFG.treasury),lamOp0=await c.getBalance(op.publicKey);
 const rB=await send([ixSettle('auto_release',evil.publicKey,B.order)],[evil],{name:'D16 stranger triggers auto_release B (positive; fees 1 % fixed at creation)'});
 const lamOp1=await c.getBalance(op.publicKey);
 const rC=await send([ixSettle('refund_stale_dispute',evil.publicKey,Cc.order)],[evil],{name:'D17 stranger triggers the stale-dispute refund C (positive)'});
 const bb2=await bal(bATA),sb2=await bal(sATA),tb2=await bal(CFG.treasury);
 check('D19 amounts (fees fixed at creation = 1 %): B pays seller 0.99 + treasury 0.02, dust 7 → seller (22-dic); C refunds buyer 1.01 in full (no fee)','seller +990007, treasury +20000, buyer +1010000','seller +'+(sb2-sb0)+', treasury +'+(tb2-tb0)+', buyer +'+(bb2-bb),(sb2-sb0)===990007n&&(tb2-tb0)===20000n&&(bb2-bb)===1010000n);
 const evB=settledEvent(rB.logs),evC=settledEvent(rC.logs);
 check('D19b events: B reason 2 (auto), C reason 5 (timed out)','2 / 5',(evB&&evB.reason)+' / '+(evC&&evC.reason),evB&&evB.reason===2&&evC&&evC.reason===5);
 {const rentBack=(await c.getMinimumBalanceForRentExemption(186))+(await c.getMinimumBalanceForRentExemption(165))-10000;
  check('D19c rent of order + vault back to the rent payer (operator): rent(186)+rent(165) − 10,000 fee of D16','+'+rentBack,'+'+(lamOp1-lamOp0),lamOp1-lamOp0===rentBack);}
 await send([ixSettle('auto_release',evil.publicKey,B.order)],[evil],{name:'D20 auto_release B again (double settlement)',expect:'AccountNotInitialized'});
 const out={at:new Date().toISOString(),program:PID.toBase58(),config:cfgPda.toBase58(),results:R.map(({logs,meta,...r})=>r)};
 fs.writeFileSync(process.env.OUT||'/tmp/sm/aud_minimo_results.json',JSON.stringify(out,null,1));
 console.log('SUMMARY',R.filter(r=>r.pass).length,'/',R.length,'pass');
})().catch(e=>{console.log('FATAL',e.stack);fs.writeFileSync(process.env.OUT||'/tmp/sm/aud_minimo_results.json',JSON.stringify({fatal:String(e.stack),results:R.map(({logs,meta,...r})=>r)},null,1));});
