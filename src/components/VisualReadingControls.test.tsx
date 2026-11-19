import {describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import VisualReadingControls from './VisualReadingControls';
const props={label:'PDF实际渲染页观察 2/20 已保存 · 覆盖未完成',confirmed:false,disabled:false,running:false,onConfirm:vi.fn(),onStart:vi.fn(),onStop:vi.fn()};
describe('visual queue consent UI',()=>{
 it('shows exact scope and cost/partial boundaries before confirmation',()=>{const html=renderToStaticMarkup(<VisualReadingControls {...props} model="Vision · provider"/>);expect(html).toContain('最多 12');expect(html).toContain('嵌图不代表整页');expect(html).toContain('预算未核实或结果未知立即停止');expect(html).toContain('覆盖未完成');expect(html).toContain('不是其他资料或以后新版本的授权');expect(html).toContain('disabled');});
 it('requires explicit model',()=>{expect(renderToStaticMarkup(<VisualReadingControls {...props} confirmed/>)).toContain('尚未配置');});
 it('exposes stop only while running and explains in-flight limitation',()=>{const html=renderToStaticMarkup(<VisualReadingControls {...props} model="Vision" running disabled/>);expect(html).toContain('停止后续视觉单元');expect(html).toContain('不保证免除在途费用');expect(renderToStaticMarkup(<VisualReadingControls {...props}/>)).not.toContain('停止后续视觉单元');});
});

function nodes(t:any,p:(n:any)=>boolean):any[]{if(!t||typeof t!=='object')return [];if(Array.isArray(t))return t.flatMap(n=>nodes(n,p));return [...(p(t)?[t]:[]),...nodes(t.props?.children,p)];}
it('routes confirmation/start/stop as explicit events without starting on render',()=>{
 const onConfirm=vi.fn(),onStart=vi.fn(),onStop=vi.fn();const tree=VisualReadingControls({...props,model:'Vision',confirmed:true,running:true,onConfirm,onStart,onStop});
 expect(onStart).not.toHaveBeenCalled();nodes(tree,n=>n.type==='input')[0].props.onChange({target:{checked:false}});expect(onConfirm).toHaveBeenCalledWith(false);
 const buttons=nodes(tree,n=>n.type==='button');buttons[0].props.onClick();buttons[1].props.onClick();expect(onStart).toHaveBeenCalledTimes(1);expect(onStop).toHaveBeenCalledTimes(1);
});
