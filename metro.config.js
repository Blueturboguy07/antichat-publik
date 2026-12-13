const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

//const localPackagePaths = ['localpath/code/llama.rn'];

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */

const defaultConfig = getDefaultConfig(__dirname);
const {assetExts, sourceExts} = defaultConfig.resolver;

const config = {
  // ANTICHAT: bump when babel.config.js changes (Metro does not key its cache
  // on Babel plugin options). 2 = Unistyles plugin enabled. The build env
  // flags babel.config.js bakes in are part of the key too: without them a
  // store build reused a test build's code (crash reports on).
  cacheVersion: [
    'antichat-2',
    process.env.ANTICHAT_RELAY_URL || '',
    process.env.ANTICHAT_DIAG_URL || '',
  ].join('|'),
  resolver: {
    //nodeModulesPaths: [...localPackagePaths], // update to resolver
    assetExts: assetExts.filter(ext => ext !== 'svg'),
    sourceExts: [...sourceExts, 'svg'],
    // ANTICHAT: local reference checkouts and model files are not app code.
    blockList: ['refs', 'models'].map(
      dir => new RegExp(`^${require('path').join(__dirname, dir)}/.*`),
    ),
    // ANTICHAT: the fake connectors (relay + Composio in the app) exist only
    // in test builds made with ANTICHAT_RELAY_URL=fake://connectors. Every
    // other build, store builds included, bundles the empty stub instead.
    resolveRequest: (context, moduleName, platform) => {
      if (moduleName === 'antichat-fake-connectors') {
        const dir = require('path').join(
          __dirname,
          'src/antichat/testing/fakeConnectors',
        );
        return {
          type: 'sourceFile',
          filePath: require('path').join(
            dir,
            process.env.ANTICHAT_RELAY_URL === 'fake://connectors'
              ? 'index.ts'
              : 'stub.ts',
          ),
        };
      }
      return context.resolveRequest(context, moduleName, platform);
    },
  },
  transformer: {
    babelTransformerPath: require.resolve(
      'react-native-svg-transformer/react-native',
    ),
    getTransformOptions: async () => ({
      transform: {
        experimentalImportSupport: false,
        inlineRequires: true,
      },
    }),
    // Make sure decorators are properly transformed
    enableBabelRuntime: true,
  },
  //watchFolders: [...localPackagePaths],
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
