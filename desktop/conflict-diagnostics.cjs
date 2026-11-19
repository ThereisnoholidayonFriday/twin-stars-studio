const {hash}=require('./service-storage.cjs');
const CONFLICT_CODES=new Set(['CONTROL_RECORD_CONFLICT','CONTROL_FIELD_CONFLICT','CONTROL_HEADER_CONFLICT','CONTROL_HEADER_TYPE','CONTROL_DESCRIPTION_ATTRIBUTE_CONFLICT','CONTROL_DESCRIPTION_REVIEW_REQUIRED']);
function comparison(accepted,incoming){
 const encoded=value=>JSON.stringify({present:value!==undefined,value});
 const preview=value=>value===undefined?'（未提供）':JSON.stringify(value);
 const left=preview(accepted),right=preview(incoming);
 return {diagnosticVersion:1,comparisonKind:'accepted-vs-incoming',expected:left.slice(0,4000),actual:right.slice(0,4000),acceptedHash:hash(encoded(accepted)),incomingHash:hash(encoded(incoming)),previewTruncated:left.length>4000||right.length>4000,bodyChanged:false};
}
function conflictDetails(error){
 const details=error?.details;
 if(!CONFLICT_CODES.has(error?.code)||!details||Array.isArray(details))return details;
 if(details.comparisonKind==='accepted-vs-incoming')return details;
 // Legacy header diagnostics name the incoming assertion "before" and the
 // retained/runtime value "owner". Neither is automatically original evidence.
 if(Object.hasOwn(details,'before')||Object.hasOwn(details,'owner'))return {...details,...comparison(details.owner,details.before)};
 return {...details,diagnosticVersion:1,comparisonUnavailable:true};
}
module.exports={CONFLICT_CODES,comparison,conflictDetails};
