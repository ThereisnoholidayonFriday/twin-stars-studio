import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const hooks=vi.hoisted(()=>({slots:[] as any[],cursor:0}));
vi.mock('react',async original=>({...await original<any>(),useState:(initial:any)=>{const i=hooks.cursor++;hooks.slots[i]??={value:initial};return[hooks.slots[i].value,(v:any)=>{hooks.slots[i].value=typeof v==='function'?v(hooks.slots[i].value):v}]},useRef:(initial:any)=>{const i=hooks.cursor++;return hooks.slots[i]??={current:initial}},useEffect:()=>{}}));
vi.mock('react-dom',async original=>({...await original<any>(),createPortal:(children:any)=>children}));
import {ResourceLibrary} from './ProjectResources';
import {makeProject} from '../data';
const manage=vi.fn(),change=vi.fn();let project:any;
function render(){hooks.cursor=0;return ResourceLibrary({project,onChange:change,onClose:()=>{}})}
function nodes(tree:any):any[]{if(!tree||typeof tree!=='object')return [];if(Array.isArray(tree))return tree.flatMap(nodes);return [tree,...nodes(tree.props?.children)]}
function revoke(tree:any){return nodes(tree).find(n=>n.type==='button'&&n.props.onClick?.toString().includes('"revoke"'))}
async function settle(){await Promise.resolve();await Promise.resolve();await Promise.resolve()}
beforeEach(()=>{hooks.slots=[];hooks.cursor=0;manage.mockReset();change.mockReset();vi.stubGlobal('document',{body:{}});vi.stubGlobal('window',{studioDesktop:{folder:{manage}}});project={...makeProject('audit','quick',false),linkedFolders:[{id:'g',path:'E:\\synthetic',name:'source'}]}});
afterEach(()=>vi.unstubAllGlobals());
it('failed revoke shows explicit failure and keeps the directory, then retry removes it only on success',async()=>{manage.mockResolvedValueOnce({ok:false,error:'撤销未完成，原目录授权仍然有效'}).mockResolvedValueOnce({ok:true,revoked:true});revoke(render()).props.onClick();await settle();expect(change).not.toHaveBeenCalled();let tree=render();expect(JSON.stringify(nodes(tree).filter(n=>n.props?.className==='resource-error'))+JSON.stringify(tree)).toContain('撤销未完成，原目录授权仍然有效');expect(revoke(tree)).toBeTruthy();revoke(tree).props.onClick();await settle();expect(change).toHaveBeenCalledTimes(1);expect(change.mock.calls[0][0].linkedFolders).toEqual([]);expect(manage).toHaveBeenLastCalledWith('g',{action:'revoke',scope:project.id})});
it('rejected revoke transport never removes the directory',async()=>{manage.mockRejectedValueOnce(Error('connection lost'));revoke(render()).props.onClick();await settle();expect(change).not.toHaveBeenCalled();expect(JSON.stringify(render())).toContain('connection lost')});
