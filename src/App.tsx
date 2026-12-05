// src/App.tsx
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    Splitter,
    Alert,
    Button,
    Collapse,
    ConfigProvider,
    Dropdown,
    Flex,
    MenuProps,
    Space,
    Typography,
    Tabs,
    Card,
    Popover,
    Modal,
    Tooltip
} from "antd";
import {
    AppstoreOutlined,
    BookOutlined,
    CameraOutlined,
    CompassOutlined,
    DeleteOutlined,
    GlobalOutlined,
    PlusOutlined,
    ReloadOutlined,
    SettingOutlined,
    GithubOutlined,
    FileTextOutlined,
    MoonOutlined,
    SunOutlined,
    RobotOutlined,
    CopyOutlined
} from "@ant-design/icons";
import { HappyProvider } from '@ant-design/happy-work-theme';
import ThreeCanvas, { ThreeCanvasHandle } from "./components/ThreeCanvas";
import "antd/dist/reset.css";
import { CameraOptions, Text3DData, WorkspaceData } from "./types/text";
import TextSettingsPanel from "./components/TextSettingsPanel.tsx";
import { materialGradientLightBlue, materialGradientMediumYellow } from "./presetMaterials.ts";
import { MessageProvider, useMessage } from "./contexts/MessageContext";
import { useLanguage } from "./language.tsx";
import SceneAndCameraSettingsPanel from "./components/SceneAndCameraSettingsPanel.tsx";
import { builtinFontsTextureYOffset } from "./utils/fonts.ts";
import {
    exportWorkspace,
    importWorkspaceFromFile,
    saveWorkspaceToLocalStorage,
    loadWorkspaceFromLocalStorage
} from "./utils/workspaceIO";
import { FontProvider, useFonts } from "./contexts/FontContext";
import { MaterialProvider } from './contexts/MaterialContext';
import { getTitleCapabilities, prepareTitle, TITLE_DEFAULTS } from "./utils/titleRender";
import skillEnglish from "../skills/cube-3d-text/SKILL.md?raw";
import skillChinese from "../skills/cube-3d-text/locales/zh-CN.md?raw";
import skillJapanese from "../skills/cube-3d-text/locales/ja-JP.md?raw";
import {
    applyTheme,
    createAppThemeConfig,
    getInitialTheme,
    ThemeMode
} from "./utils/theme";

const renderMode = new URLSearchParams(window.location.search).get("mode") === "render";
const skillByLanguage: Record<string, string> = {
    zh_CN: skillChinese,
    en_US: skillEnglish,
    ja_JP: skillJapanese,
};

interface AppContentProps {
    themeMode: ThemeMode;
    onThemeToggle: () => void;
}

const AppContent: React.FC<AppContentProps> = ({ themeMode, onThemeToggle }) => {
    const { language, setLanguage, gLang } = useLanguage();
    const messageApi = useMessage();
    const { fontsMap } = useFonts();

    const [globalFontId, setGlobalFontId] = useState(language === "en_US" ? "Minecraft Ten" : "Fusion Pixel 10px");
    const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

    useEffect(() => {
        const handleResize = () => {
            setIsMobile(window.innerWidth < 768);
        };
        window.addEventListener('resize', handleResize);
        handleResize();
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const [texts, setTexts] = useState<Text3DData[]>(() => renderMode ? [] : [
        {
            content: gLang('defaultText1'),
            opts: {
                size: 10,
                depth: 5,
                x: 0,
                y: 8,
                z: 0,
                rotY: 0,
                rotX: 0,
                rotZ: 0,
                materials: materialGradientMediumYellow,
                outlineWidth: 0.4,
                letterSpacing: 1.0,
                spacingWidth: 0.2
            },
            position: [0, 0, 0],
            rotation: [0, 0, 0],
        },
        {
            content: gLang('defaultText2'),
            opts: {
                size: 5,
                depth: 3,
                x: 0,
                y: -4,
                z: 0,
                rotY: 0,
                rotX: 0,
                rotZ: 0,
                materials: materialGradientLightBlue,
                outlineWidth: 0.5,
                letterSpacing: 1.5,
                spacingWidth: 0.2
            },
            position: [0, 0, 0],
            rotation: [0, 0, 0],
        }
    ]);

    const preferredFallbackFontId = language === "en_US"
        ? "Minecraft Ten"
        : "Fusion Pixel 10px";
    const fallbackFontId = fontsMap[preferredFallbackFontId]
        ? preferredFallbackFontId
        : Object.keys(fontsMap)[0];
    const effectiveGlobalFontId = fontsMap[globalFontId]
        ? globalFontId
        : fallbackFontId;
    const effectiveTexts = useMemo(() => {
        let changed = false;
        const normalizedTexts = texts.map(text => {
            if (!text.fontId || fontsMap[text.fontId]) return text;
            changed = true;
            const textWithoutFont = { ...text };
            delete textWithoutFont.fontId;
            return textWithoutFont;
        });
        return changed ? normalizedTexts : texts;
    }, [fontsMap, texts]);

    const [cameraOptions, setCameraOptions] = useState<CameraOptions>({
        fov: 75,
        userZoomFactor: 1
    });
    const [renderRevision, setRenderRevision] = useState(0);
    const renderRevisionRef = useRef(0);
    const renderingRef = useRef(false);
    const lastRenderUrlRef = useRef<string | null>(null);
    const [skillOpen, setSkillOpen] = useState(false);

    const [textPanelActiveKeys, setTextPanelActiveKeys] = useState<string[]>(['1']);

    const [lastWorkshop, setLastWorkshop] = useState<WorkspaceData | null>(
        () => renderMode ? null : loadWorkspaceFromLocalStorage(messageApi)
    );

    const threeCanvasRef = useRef<ThreeCanvasHandle>(null);

    const handleScreenshot = () => {
        if (threeCanvasRef.current) {
            threeCanvasRef.current.takeScreenshot();
        }
    };

    const handleOutputOption: MenuProps['onClick'] = (e) => {
        if (threeCanvasRef.current) {
            if (e.key === 'json') {
                const workspace: WorkspaceData = {
                    fontId: effectiveGlobalFontId,
                    texts: effectiveTexts
                };
                exportWorkspace(workspace);
                messageApi?.success(gLang('projectExportSuccess'));
            } else if (e.key === 'glb' || e.key === 'gltf' || e.key === 'obj' || e.key === 'stl') {
                threeCanvasRef.current.exportScene(e.key);
            }
        }
    };

    const handleResetCamera = () => {
        if (threeCanvasRef.current) {
            threeCanvasRef.current.resetCamera();
        }
    }

    const autosaveReadyRef = useRef(false);

    useEffect(() => {
        if (renderMode) return;
        const timeoutId = window.setTimeout(() => {
            autosaveReadyRef.current = true;
        }, 5000);

        return () => window.clearTimeout(timeoutId);
    }, []);

    useEffect(() => {
        if (renderMode) return;
        if (!autosaveReadyRef.current) {
            return;
        }
        const workspace: WorkspaceData = {
            fontId: effectiveGlobalFontId,
            texts: effectiveTexts
        };
        saveWorkspaceToLocalStorage(workspace, messageApi);
        const timeoutId = window.setTimeout(() => setLastWorkshop(null), 0);
        return () => window.clearTimeout(timeoutId);
    }, [effectiveGlobalFontId, effectiveTexts, messageApi]);

    useEffect(() => {
        if (!renderMode) return;
        window.cube3DText = {
            getCapabilities: getTitleCapabilities,
            renderTitle: async (spec, options) => {
                if (renderingRef.current) throw new Error("A title render is already in progress");
                renderingRef.current = true;
                try {
                    const prepared = await prepareTitle(spec);
                    let canvas = threeCanvasRef.current;
                    if (!canvas) {
                        const waitUntil = Date.now() + 5000;
                        while (!canvas && Date.now() < waitUntil) {
                            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
                            canvas = threeCanvasRef.current;
                        }
                    }
                    if (!canvas) throw new Error("The 3D canvas is not ready");
                    const revision = ++renderRevisionRef.current;
                    setGlobalFontId(TITLE_DEFAULTS.fontId);
                    setTexts(prepared.texts);
                    setRenderRevision(revision);
                    const blob = await canvas.renderPng({
                        revision,
                        lineCount: prepared.texts.length,
                        width: prepared.width,
                        height: prepared.height,
                        padding: prepared.padding,
                        camera: prepared.camera,
                        screenOutline: prepared.screenOutline,
                    });
                    const fileName = "cube-3d-text.png";
                    const url = URL.createObjectURL(blob);
                    if (lastRenderUrlRef.current) URL.revokeObjectURL(lastRenderUrlRef.current);
                    lastRenderUrlRef.current = url;
                    const triggerDownload = options?.triggerDownload ?? true;
                    if (triggerDownload) {
                        const link = document.createElement("a");
                        link.href = url;
                        link.download = fileName;
                        link.click();
                    }
                    let pngBase64: string | undefined;
                    if (options?.returnBase64) {
                        const bytes = new Uint8Array(await blob.arrayBuffer());
                        let binary = "";
                        const chunkSize = 0x8000;
                        for (let i = 0; i < bytes.length; i += chunkSize) {
                            binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
                        }
                        pngBase64 = btoa(binary);
                    }
                    return {
                        width: prepared.width,
                        height: prepared.height,
                        fileName,
                        downloadUrl: url,
                        ...(pngBase64 ? { pngBase64 } : {}),
                    };
                } finally {
                    renderingRef.current = false;
                }
            },
        };
        return () => {
            delete window.cube3DText;
            if (lastRenderUrlRef.current) URL.revokeObjectURL(lastRenderUrlRef.current);
        };
    }, []);

    const handleAddText = () => {
        setTexts([
            ...texts,
            {
                content: 'New Text',
                opts: {
                    size: 5,
                    depth: 3,
                    x: 0,
                    y: texts.length * -6,
                    z: 0,
                    rotY: 0,
                    rotX: 0,
                    rotZ: 0,
                    materials: materialGradientLightBlue,
                    outlineWidth: 0.5,
                    letterSpacing: 1.5,
                    spacingWidth: 0.2
                },
                position: [0, 0, 0],
                rotation: [0, 0, 0]
            }
        ]);
    }

    const [chinaMirrorAlertModal, setChinaMirrorAlertModal] = useState(false);

    useEffect(() => {
        if (window.location.hostname === '3dtext.easecation.net') {
            const hideChinaMirrorAlertUntil = localStorage.getItem('hideChinaMirrorAlertUntil');
            if (hideChinaMirrorAlertUntil && parseInt(hideChinaMirrorAlertUntil) > Date.now()) {
                return;
            }
            fetch('https://api.ip.sb/geoip')
                .then((res) => res.json())
                .then((data) => {
                    if (data.country_code === 'CN') {
                        setChinaMirrorAlertModal(true);
                    }
                })
                .catch((err) => {
                    console.error('IP 查询失败', err);
                });
        }
    }, []);

    const [tabActiveKey, setTabActiveKey] = useState('1');

    const onTabChange = (key: string) => {
        setTabActiveKey(key);
    };

    const onTabEdit = (e: React.MouseEvent | React.KeyboardEvent | string, action: 'add' | 'remove') => {
        if (action === 'add') {
            handleAddText();
            setTabActiveKey((texts.length + 1).toString());
        } else {
            if (typeof e === 'string') {
                const removedIndex = parseInt(e, 10) - 1;
                const activeIndex = parseInt(tabActiveKey, 10) - 1;
                const remainingCount = texts.length - 1;

                if (remainingCount <= 0) {
                    setTabActiveKey('1');
                } else if (activeIndex === removedIndex) {
                    setTabActiveKey(String(Math.min(removedIndex, remainingCount - 1) + 1));
                } else if (activeIndex > removedIndex) {
                    setTabActiveKey(String(activeIndex));
                }

                const newTexts = [...texts];
                newTexts.splice(removedIndex, 1);
                setTexts(newTexts);
            }
        }
    };

    const handleTextFontChange = (index: number, fontId: string | undefined) => {
        const newTexts = [...texts];
        if (fontId) {
            newTexts[index].fontId = fontId;
        } else {
            delete newTexts[index].fontId;
        }
        setTexts(newTexts);
    };

    const isDarkMode = themeMode === "dark";

    return (
        <main className="app-shell">
                <Modal
                    title={gLang('notice')}
                    open={chinaMirrorAlertModal}
                    okText={gLang('gotoNow')}
                    width={400}
                    onOk={() => {
                        window.location.href = 'https://3dt.easecation.net';
                    }}
                    cancelText={gLang('hideFor7Days')}
                    onCancel={() => {
                        setChinaMirrorAlertModal(false);
                        localStorage.setItem('hideChinaMirrorAlertUntil', String(Date.now() + 7 * 24 * 60 * 60 * 1000));
                    }}
                >
                    {gLang('chinaMirrorNotice')}
                </Modal>
                <Modal
                    title={gLang('aiSkill.title')}
                    open={skillOpen}
                    onCancel={() => setSkillOpen(false)}
                    width="min(720px, calc(100vw - 32px))"
                    footer={
                        <Button
                            type="primary"
                            icon={<CopyOutlined />}
                            onClick={async () => {
                                try {
                                    await navigator.clipboard.writeText(skillByLanguage[language] || skillEnglish);
                                    messageApi?.success(gLang('aiSkill.copySuccess'));
                                } catch {
                                    messageApi?.error(gLang('aiSkill.copyFailed'));
                                }
                            }}
                        >
                            {gLang('aiSkill.copy')}
                        </Button>
                    }
                >
                    <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "60vh", overflow: "auto", color: "inherit", fontSize: 13, lineHeight: 1.5 }}>
                        {skillByLanguage[language] || skillEnglish}
                    </pre>
                </Modal>
                {isMobile && (
                    <Popover
                        title={gLang('cameraSettings')}
                        overlayStyle={{ width: "90%" }}
                        content={
                            <ConfigProvider
                                theme={{
                                    components: {
                                        Form: {
                                            itemMarginBottom: 0
                                        }
                                    },
                                }}
                            >
                            <SceneAndCameraSettingsPanel
                                selectedFont={effectiveGlobalFontId}
                                setSelectedFont={setGlobalFontId}
                                cameraOptions={cameraOptions}
                                setCameraOptions={setCameraOptions}
                            />
                            </ConfigProvider>
                        }
                        trigger="click"
                        placement="bottomRight"
                    >
                        <Button aria-label={gLang('cameraSettings')} style={{ position: "absolute", left: 20, top: 20, zIndex: 1 }}>
                            <SettingOutlined />
                        </Button>
                    </Popover>
                )}
                <Splitter layout={isMobile ? 'vertical' : 'horizontal'} className="editor-splitter">
                    {!isMobile && (
                        <Splitter.Panel
                            className="settings-sidebar"
                            defaultSize={300}
                            min={250}
                            max={500}
                            style={{ padding: 16, overflow: "auto" }}
                        >
                            <Flex vertical gap={"middle"} style={{ width: "100%" }}>
                                <Collapse
                                    defaultActiveKey={["camera"]}
                                    bordered={false}
                                    className="settings-card"
                                    items={[
                                        {
                                            key: "camera",
                                            label: gLang("cameraSettings"),
                                            children: (
                                                <SceneAndCameraSettingsPanel
                                                    selectedFont={effectiveGlobalFontId}
                                                    setSelectedFont={setGlobalFontId}
                                                    cameraOptions={cameraOptions}
                                                    setCameraOptions={setCameraOptions}
                                                />
                                            )
                                        }
                                    ]}
                                />
                                {texts.length > 0 &&
                                    <Collapse
                                        activeKey={textPanelActiveKeys}
                                        onChange={setTextPanelActiveKeys}
                                        bordered={false}
                                        className="settings-card"
                                        items={texts.map((text, index) => ({
                                            key: (index + 1).toString(),
                                            label: text.content ? text.content : gLang(`textPanelTitle`, { index: index + 1 }),
                                            extra: (
                                                <Flex style={{ height: 22, width: 22, marginTop: -2 }}>
                                                    <Button
                                                        type={"text"}
                                                        size={'small'}
                                                        style={{
                                                            height: 26,
                                                            width: 26,
                                                        }}
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            const newTexts = [...texts];
                                                            newTexts.splice(index, 1);
                                                            setTexts(newTexts);
                                                            setTextPanelActiveKeys(activeKeys => activeKeys.flatMap(key => {
                                                                const activeIndex = parseInt(key, 10) - 1;
                                                                if (activeIndex === index) return [];
                                                                if (activeIndex > index) return [String(activeIndex)];
                                                                return [key];
                                                            }));
                                                        }}
                                                    >
                                                        <DeleteOutlined style={{ opacity: 0.5 }} />
                                                    </Button>
                                                </Flex>
                                            ),
                                            children: (
                                                <TextSettingsPanel
                                                    text={text.content}
                                                    textOptions={text.opts}
                                                    fontId={text.fontId && fontsMap[text.fontId] ? text.fontId : undefined}
                                                    globalFontId={effectiveGlobalFontId}
                                                    onTextChange={(newText) => {
                                                        const newTexts = [...texts];
                                                        newTexts[index].content = newText;
                                                        setTexts(newTexts);
                                                    }}
                                                    onTextOptionsChange={(newOptions) => {
                                                        const newTexts = [...texts];
                                                        newTexts[index].opts = newOptions;
                                                        setTexts(newTexts);
                                                    }}
                                                    onFontChange={(fontId) => handleTextFontChange(index, fontId)}
                                                />
                                            )
                                        }))}
                                    />
                                }
                                <Button
                                    type="dashed"
                                    icon={<PlusOutlined />}
                                    onClick={() => {
                                        setTexts([
                                            ...texts,
                                            {
                                                content: 'New Text',
                                                opts: {
                                                    size: 5,
                                                    depth: 3,
                                                    x: 0,
                                                    y: texts.length * -6,
                                                    z: 0,
                                                    rotY: 0,
                                                    rotX: 0,
                                                    rotZ: 0,
                                                    materials: materialGradientLightBlue,
                                                    outlineWidth: 0.5,
                                                    letterSpacing: 1.5,
                                                    spacingWidth: 0.2
                                                },
                                                position: [0, 0, 0],
                                                rotation: [0, 0, 0]
                                            }
                                        ]);
                                        setTextPanelActiveKeys([(texts.length + 1).toString()]);
                                    }}
                                >
                                    {gLang('addText')}
                                </Button>
                            </Flex>
                        </Splitter.Panel>
                    )}
                    <Splitter.Panel className="canvas-stage" style={{ position: "relative" }}>
                        <ThreeCanvas
                            ref={threeCanvasRef}
                            cameraOptions={cameraOptions}
                            setCameraOptions={setCameraOptions}
                            texts={effectiveTexts}
                            renderRevision={renderRevision}
                            globalFontId={effectiveGlobalFontId}
                            fontsMap={fontsMap}
                            globalTextureYOffset={builtinFontsTextureYOffset[effectiveGlobalFontId] ?? 0}
                        />
                        <Flex gap={"small"} style={{ position: "absolute", top: 20, right: 20, zIndex: 1 }}>
                            <Tooltip title={gLang('aiSkill.tooltip')}>
                                <Button icon={<RobotOutlined />} onClick={() => setSkillOpen(true)} aria-label={gLang('aiSkill.title')}>
                                    {!isMobile && gLang('aiSkill.button')}
                                </Button>
                            </Tooltip>
                            <Button
                                type="default"
                                icon={<ReloadOutlined />}
                                onClick={handleResetCamera}
                            >
                                {!isMobile && gLang('resetCamera')}
                            </Button>
                            <HappyProvider>
                                <Tooltip title={isMobile ? gLang('screenshot') : undefined}>
                                    <Dropdown.Button
                                        type="primary"
                                        menu={{
                                            items: [
                                                {
                                                    key: 'json',
                                                    label: gLang('output.json'),
                                                    icon: <FileTextOutlined />
                                                },
                                                {
                                                    key: 'glb',
                                                    label: gLang('output.glb'),
                                                    icon: <AppstoreOutlined />
                                                },
                                                {
                                                    key: 'obj',
                                                    label: gLang('output.obj'),
                                                    icon: <BookOutlined />
                                                },
                                                {
                                                    key: 'stl',
                                                    label: gLang('output.stl'),
                                                    icon: <CompassOutlined />
                                                },
                                            ],
                                            onClick: handleOutputOption
                                        }}
                                        onClick={handleScreenshot}
                                    >
                                        <CameraOutlined />
                                        {!isMobile && gLang('screenshot')}
                                    </Dropdown.Button>
                                </Tooltip>
                            </HappyProvider>

                        </Flex>

                        <Flex className="canvas-toolbar" style={{ position: "absolute", bottom: 8, right: 8, zIndex: 1 }}>
                            <Tooltip title={gLang(isDarkMode ? 'switchToLightMode' : 'switchToDarkMode')}>
                                <Button
                                    type="text"
                                    aria-label={gLang(isDarkMode ? 'switchToLightMode' : 'switchToDarkMode')}
                                    icon={isDarkMode ? <SunOutlined /> : <MoonOutlined />}
                                    onClick={onThemeToggle}
                                />
                            </Tooltip>
                            <a href="https://github.com/EaseCation/cube-3d-text" target="_blank" rel="noopener noreferrer">
                                <Button type={'text'} style={{ padding: "0px 12px" }}>
                                    <Typography.Text type={'secondary'}>
                                        <Space size={'small'}>
                                            <GithubOutlined />
                                            {gLang('githubRepo')}
                                        </Space>
                                    </Typography.Text>
                                </Button>
                            </a>
                            <Button
                                type={'text'}
                                style={{ padding: "0px 12px" }}
                                onClick={() => {
                                    const input = document.createElement('input');
                                    input.type = 'file';
                                    input.accept = '.json';
                                    input.onchange = (e) => {
                                        const file = (e.target as HTMLInputElement).files?.[0];
                                        if (file) {
                                            importWorkspaceFromFile(file, messageApi, gLang)
                                                .then(workspace => {
                                                    setGlobalFontId(workspace.fontId);
                                                    setTexts(workspace.texts);
                                                })
                                                .catch(error => {
                                                    console.error('导入失败:', error);
                                                });
                                        }
                                    };
                                    input.click();
                                }}
                            >
                                <Typography.Text type={'secondary'}>
                                    <Space size={'small'}>
                                        <FileTextOutlined />
                                        {gLang('openProject')}
                                    </Space>
                                </Typography.Text>
                            </Button>
                            <Dropdown
                                menu={{
                                    items: [
                                        { key: 'zh_CN', label: gLang('zh_CN') },
                                        { key: 'en_US', label: gLang('en_US') },
                                        { key: 'ja_JP', label: gLang('ja_JP') },
                                    ],
                                    selectable: true,
                                    defaultSelectedKeys: [language],
                                    onSelect: ({ key }) => setLanguage(key)
                                }}
                            >
                                <Button type={'text'} style={{ padding: "0px 12px" }}>
                                    <Typography.Text type={'secondary'}>
                                        <Space size={'small'}>
                                            <GlobalOutlined />
                                            {gLang(language)}
                                        </Space>
                                    </Typography.Text>
                                </Button>
                            </Dropdown>
                        </Flex>

                        <Flex style={{ position: "absolute", top: 16, zIndex: 1, width: "100%", pointerEvents: "none", left: 0 }} justify={'center'}>
                            {lastWorkshop && (
                                <Alert
                                    message={gLang('lastSaved.message', { count: lastWorkshop.texts.length })}
                                    type="info"
                                    showIcon
                                    style={{ pointerEvents: "auto" }}
                                    action={
                                        <Space size={0} style={{ marginLeft: 12 }}>
                                            <Button
                                                size="small"
                                                type="text"
                                                style={{ paddingLeft: 4, paddingRight: 4 }}
                                                onClick={() => {
                                                    setLastWorkshop(null);
                                                    localStorage.removeItem('workspace');
                                                }}
                                            >
                                                {gLang('lastSaved.delete')}
                                            </Button>
                                            <Button
                                                size="small"
                                                type="link"
                                                style={{ paddingLeft: 4, paddingRight: 4 }}
                                                onClick={() => {
                                                    setGlobalFontId(lastWorkshop.fontId);
                                                    setTexts(lastWorkshop.texts);
                                                    setLastWorkshop(null);
                                                }}
                                            >
                                                {gLang('lastSaved.apply')}
                                            </Button>
                                        </Space>
                                    }
                                    closable
                                />
                            )}
                        </Flex>
                    </Splitter.Panel>

                    {isMobile && (
                        <Splitter.Panel className="mobile-settings" defaultSize={"50%"} min={200}>
                            <Flex vertical style={{ height: "100%", padding: 16 }}>
                                <Tabs
                                    tabBarStyle={{ marginBottom: 0 }}
                                    removeIcon={<DeleteOutlined />}
                                    onChange={onTabChange}
                                    activeKey={tabActiveKey}
                                    type="editable-card"
                                    onEdit={onTabEdit}
                                    items={texts.map((text, index) => {
                                        return {
                                            key: String(index + 1),
                                            label: text.content || gLang('textPanelTitle', { index: index + 1 })
                                        };
                                    })}
                                />
                                {
                                    texts.map((text, index) => (
                                        <Card
                                            key={String(index + 1)}
                                            style={{
                                                display: tabActiveKey === String(index + 1) ? "block" : "none",
                                                overflow: "auto",
                                                height: "100%",
                                                borderTopLeftRadius: 0
                                            }}
                                            styles={{
                                                body: {
                                                    overflow: "auto",
                                                }
                                            }}
                                        >
                                            <TextSettingsPanel
                                                text={text.content}
                                                textOptions={text.opts}
                                                fontId={text.fontId && fontsMap[text.fontId] ? text.fontId : undefined}
                                                globalFontId={effectiveGlobalFontId}
                                                onTextChange={(newText) => {
                                                    const newTexts = [...texts];
                                                    newTexts[index].content = newText;
                                                    setTexts(newTexts);
                                                }}
                                                onTextOptionsChange={(newOptions) => {
                                                    const newTexts = [...texts];
                                                    newTexts[index].opts = newOptions;
                                                    setTexts(newTexts);
                                                }}
                                                onFontChange={(fontId) => handleTextFontChange(index, fontId)}
                                            />
                                        </Card>
                                    ))
                                }
                            </Flex>
                        </Splitter.Panel>
                    )}
                </Splitter>
        </main>
    );
};

const App: React.FC = () => {
    const [themeMode, setThemeMode] = useState<ThemeMode>(getInitialTheme);

    useLayoutEffect(() => {
        applyTheme(themeMode);
    }, [themeMode]);

    const themeConfig = useMemo(() => createAppThemeConfig(themeMode), [themeMode]);

    return (
        <ConfigProvider theme={themeConfig}>
            <MessageProvider>
                <FontProvider>
                    <MaterialProvider>
                        <AppContent
                            themeMode={themeMode}
                            onThemeToggle={() => setThemeMode(current =>
                                current === "dark" ? "light" : "dark"
                            )}
                        />
                    </MaterialProvider>
                </FontProvider>
            </MessageProvider>
        </ConfigProvider>
    );
};

export default App;
