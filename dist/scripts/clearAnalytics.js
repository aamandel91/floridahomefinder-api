import 'dotenv/config';
import mongoose from 'mongoose';
async function run() {
    await mongoose.connect(process.env.MONGODB_URI);
    const result = await mongoose.connection.collection('analyticsevents').deleteMany({});
    console.log('Deleted', result.deletedCount, 'analytics events');
    await mongoose.disconnect();
}
run().catch(console.error);
//# sourceMappingURL=clearAnalytics.js.map