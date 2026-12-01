// 每幅图的题名、逐面板图注和数据性质独立于画板几何，图库、辅助技术和导出复用同一版本。
export const sampleCaptions = {
  'transport-section': {
    titleEn: 'Capillary supply in a porous ceramic evaporator',
    zh: 'a 陶板与水槽的剖切示意。箭头表示热流、供水和蒸气逸出方向，层厚为示意。b 两种合成孔隙截面，视野均宽 120 µm。下方在相同接触角下比较两种半径的孔口弯月面与毛细压力差。c 同一骨架上四个时刻的液体前沿。d 浸润模型 h² = Kt，K 分别为 0.36 和 0.16 mm² s⁻¹。形貌与数据均由模型生成。',
    en: 'a, Cutaway of the porous evaporator and reservoir. Arrows indicate heat, liquid and vapour transport. Layer thicknesses are schematic. b, Two synthetic pore sections (field width, 120 µm each). Corresponding pore mouths illustrate how radius changes meniscus curvature and capillary pressure at a common contact angle. c, Wetting fronts at four times in the same pore skeleton. d, Modelled height versus the square root of time for K = 0.36 and 0.16 mm² s⁻¹ in h² = Kt. Morphologies and data are simulated.',
  },
  'strategy-atlas': {
    titleEn: 'Passive roof cooling under common boundary conditions',
    zh: 'a 建筑轴测图与屋顶平面中的数字定位三种构造。b 对应截面的短波遮蔽、通风显热交换和蒸发散热。c 晴天边界条件下的模拟表面温度。d 相对基准屋面的峰值温降。弱通风、供水受限时的模型系数分别为 0.30、0.25。',
    en: 'a, Axonometric building and roof plan. Numerals locate three roof assemblies. b, Sections showing solar shading, sensible heat removal by airflow and evaporative cooling. c, Simulated roof temperatures over one clear day. d, Peak temperature reductions relative to the reference roof. Airflow and water-supply factors are 0.30 and 0.25 in the respective limiting cases.',
  },
  'pipeline-3stage': {
    titleEn: 'Line-wise correction of a simulated thin-film surface scan',
    zh: 'a 光杠杆、分割探测器与压电扫描台。b 往返扫描读数，每行用两端各三个点估计偏置。c 原始高度。d 校正高度。c、d 共用色标。e 校正值减去生成真值的残差。f 第 17 行剖线。场宽 8 µm、高 6 µm，网格为 49 × 37 点，全部观测为模拟数据。',
    en: 'a, Optical lever, split detector and piezo stage. b, Bidirectional line scans. Three points at either end of each row estimate its offset. c, Raw height. d, Corrected height, on the same scale as c. e, Corrected height minus the generating surface. f, Profiles along row 17. All readings are simulated on a 49 × 37 grid over 8 × 6 µm.',
  },
  'ablation-compare': {
    titleEn: 'Depth-resolved water retention in paired soil columns',
    zh: 'a 来自同一模拟土样的裸土与覆盖土柱，共 12 对。b、c 第 10 天的平均体积含水率 θ 及配对差 Δθ。截面宽 36 cm、深 30 cm，虚线对应 θ = 24% 或 Δθ = 6 个百分点。d 整柱均值，色带为组内 ±1 个标准差。e 分层配对差，菱形与横线表示均值及配对 t 的 95% 置信区间。f 每条线连接同一对土柱的末次观测。',
    en: 'a, Bare and mulched soil columns from 12 simulated pairs. b,c, Mean volumetric water content θ at day 10 and its paired difference Δθ in percentage points (pp). Sections span 36 × 30 cm. Dashed isolines mark 24% and 6 pp, respectively. d, Column means with ±1 group standard deviation. e, Paired depth effects. Diamonds and bars denote means and paired-t 95% confidence intervals. f, Lines connect final observations from the same pair.',
  },
  'closed-loop': {
    titleEn: 'Sequential alignment of a tip–tilt mirror',
    zh: 'a 双轴反射镜与探测阵列。实线表示光束，虚线表示控制信号。b 截至第 k 次测量的最佳光斑，十字为读出位置。c–e 第八次观测后的预测均值、标准差和采集函数 UCB = μ + 1.15σ。角度单位为 mrad。实点为已有观测，空心圈为下一候选。f 两种策略共用前三个观测，预算均为 14 次。光场与优化过程为数值模拟。',
    en: 'a, Tip–tilt mirror and detector array. Solid paths indicate the beam and dashed paths the control signal. b, Best spot through measurement k. Crosshairs mark the readout. c–e, Posterior mean, standard deviation and acquisition score UCB = μ + 1.15σ after eight observations. Angles are in mrad. Filled markers are sampled settings and the open ring marks the next candidate. f, Both searches share three initial observations and a budget of 14. The optical fields and searches are simulated.',
  },
  'diffraction-workflow': {
    titleEn: 'Powder diffraction profile refinement and diagnostic checks',
    zh: 'a 原始衍射环与标准样同定探测几何，得到一维积分谱。候选相给出反射位置；背景与峰形拟合后查看差谱，未通过时重查峰形。b 合成观测、拟合曲线、反射位置和同单位残差共用 2θ 坐标。全谱抽稀显示空心观测点，局部插图显示 (111) 峰附近的全部测点，横轴为相对峰心的角差。拟合使用全网格。示意图和模拟数据仅用于说明流程。',
    en: 'a, A reference calibrant constrains detector geometry before azimuthal integration. Candidate reflections seed a profile model. Residual review either returns the fit for revision or releases the profile. b, Simulated observations, fitted profile, reflection positions and residuals share the 2θ axis. Open points are subsampled in the full pattern. The inset shows every point near (111) against angular offset from its centre. The fit uses the full grid. The detector image and data are synthetic.',
  },
  'terrain-architecture': {
    titleEn: 'A multiscale encoder–decoder for masked elevation fields',
    zh: 'a 高程与二值观测掩膜为输入。编码器逐级降采样，解码器拼接同尺度跳跃特征。张量标记为高 × 宽 × 通道数，正方网格简写为边长²。b 解码块在上采样后进行拼接、卷积和残差相加。c 掩膜 m 在观测处取 1、缺测处取 0，用观测 zₒ 和预测 ẑ 合成输出 z*。三个地图的虚线标出第 40 行，剖线中的浅色区间对应缺测列。配套 CSV 从 0 计数，该剖线对应 row = 39。解析地形与示意预测用于解释计算图。',
    en: 'a, Elevation and a binary observation mask enter a multiscale encoder. Each decoder stage concatenates a same-resolution skip tensor. Tensor shapes use side² × channels. b, A decoder block upsamples, concatenates, convolves and adds a projected residual. c, The binary mask m is 1 for observed cells and 0 for gaps. It combines observations zₒ and predictions ẑ into the output z*. Dashed lines on the three maps locate row 40. Shading in its transect marks missing columns. The accompanying CSV uses zero-based indices (row = 39). The terrain and illustrative prediction are analytic.',
  },
  'thermal-storage-wheel': {
    titleEn: 'Thermal energy storage mechanisms and representative media',
    zh: '由中心向外依次为热储放、能量关系、储热介质及机制类别。关系式两侧用不同温度、固液粒子排列、结合与分离状态表示三个机制的能量变化。显热组包括分层水箱、岩石填充床和陶瓷蓄热砖。潜热组包括冰水、包封石蜡和金属共晶。热化学组包括沸石吸附、盐水合和碳酸盐反应。等角扇区表示分类，同组的容量关系为理想化表达；ΔH 取反应或吸附焓的绝对值。图示均为原创。',
    en: 'Read outwards from thermal charge and discharge to energy relations, storage media and mechanism families. The paired symbols beside each equation represent temperature, solid–liquid ordering or binding and separation, respectively. Sensible stores use stratified water, packed rock or ceramic bricks. Latent stores use ice–water, encapsulated paraffin or a metallic eutectic. Thermochemical stores use zeolite adsorption, salt hydration or a carbonate reaction. Equal angles denote categories. Relations give ideal capacities, with |ΔH| the magnitude of the reaction or adsorption enthalpy. All schematics are original.',
  },
}
export function sampleReferenceUrl(reference) {
  return reference.url || 'https://www.nature.com/articles/' + reference.article + '/figures/' + reference.figure
}
